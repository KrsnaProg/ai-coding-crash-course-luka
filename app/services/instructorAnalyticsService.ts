import { eq, inArray, sql } from "drizzle-orm";
import { db } from "~/db";
import {
  courseRatings,
  courses,
  enrollments,
  Gender,
  lessons,
  modules,
  purchases,
  users,
  videoWatchEvents,
  type CourseStatus,
} from "~/db/schema";

// ─── Instructor Analytics Service ───
// Aggregate metrics across the courses an instructor owns, for the
// instructor dashboard. Every metric is fetched with one grouped query, so the
// query count doesn't grow with the number of courses or students.
// Uses positional parameters (project convention).

export type RatingSummary = {
  /** Mean stars rounded to 1dp, or null when there are no ratings. */
  average: number | null;
  count: number;
};

export type CourseMetrics = {
  /** Enrollments — a student in two courses counts twice in the totals. */
  students: number;
  /**
   * Estimated seconds of video watched: per student and lesson, the furthest
   * position reached, capped at the lesson length when it has one.
   */
  secondsWatched: number;
  rating: RatingSummary;
  /** Sum of amounts actually paid, in cents (team purchases included). */
  revenueCents: number;
};

export type CourseAnalytics = CourseMetrics & {
  id: number;
  title: string;
  status: CourseStatus;
};

export type GenderCounts = { female: number; male: number };

export type GenderBreakdown = {
  /** Distinct students across all owned courses — each counted once. */
  all: GenderCounts;
  /** One entry per owned course, in the same order as `courses`. */
  byCourse: (GenderCounts & { courseId: number })[];
};

export type InstructorAnalytics = {
  totals: CourseMetrics;
  courses: CourseAnalytics[];
  gender: GenderBreakdown;
};

type RatingAggregate = { sum: number; count: number };

function roundToOneDecimal(value: number) {
  return Math.round(value * 10) / 10;
}

function toRatingSummary({ sum, count }: RatingAggregate): RatingSummary {
  return {
    average: count === 0 ? null : roundToOneDecimal(sum / count),
    count,
  };
}

function getStudentCounts(courseIds: number[]) {
  const rows = db
    .select({ courseId: enrollments.courseId, count: sql<number>`count(*)` })
    .from(enrollments)
    .where(inArray(enrollments.courseId, courseIds))
    .groupBy(enrollments.courseId)
    .all();

  return new Map(rows.map((row) => [row.courseId, row.count]));
}

function getSecondsWatched(courseIds: number[]) {
  // Furthest position reached by each student in each lesson, so repeated
  // events for the same student and lesson are counted once.
  const furthest = db
    .select({
      lessonId: videoWatchEvents.lessonId,
      furthestSeconds: sql<number>`max(${videoWatchEvents.positionSeconds})`.as(
        "furthest_seconds"
      ),
    })
    .from(videoWatchEvents)
    .groupBy(videoWatchEvents.userId, videoWatchEvents.lessonId)
    .as("furthest");

  const rows = db
    .select({
      courseId: modules.courseId,
      total: sql<number>`sum(
        case
          when ${lessons.durationMinutes} is null then ${furthest.furthestSeconds}
          else min(${furthest.furthestSeconds}, ${lessons.durationMinutes} * 60)
        end
      )`,
    })
    .from(furthest)
    .innerJoin(lessons, eq(lessons.id, furthest.lessonId))
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(inArray(modules.courseId, courseIds))
    .groupBy(modules.courseId)
    .all();

  return new Map(rows.map((row) => [row.courseId, row.total]));
}

function getRatingAggregates(courseIds: number[]) {
  const rows = db
    .select({
      courseId: courseRatings.courseId,
      sum: sql<number>`sum(${courseRatings.rating})`,
      count: sql<number>`count(*)`,
    })
    .from(courseRatings)
    .where(inArray(courseRatings.courseId, courseIds))
    .groupBy(courseRatings.courseId)
    .all();

  return new Map<number, RatingAggregate>(
    rows.map((row) => [row.courseId, { sum: row.sum, count: row.count }])
  );
}

function getRevenue(courseIds: number[]) {
  const rows = db
    .select({
      courseId: purchases.courseId,
      total: sql<number>`sum(${purchases.amountPaid})`,
    })
    .from(purchases)
    .where(inArray(purchases.courseId, courseIds))
    .groupBy(purchases.courseId)
    .all();

  return new Map(rows.map((row) => [row.courseId, row.total]));
}

const femaleCount = sql<number>`count(distinct case when ${users.gender} = ${Gender.Female} then ${users.id} end)`;
const maleCount = sql<number>`count(distinct case when ${users.gender} = ${Gender.Male} then ${users.id} end)`;

function getGenderBreakdown(courseIds: number[]): GenderBreakdown {
  if (courseIds.length === 0) {
    return { all: { female: 0, male: 0 }, byCourse: [] };
  }

  const perCourse = db
    .select({
      courseId: enrollments.courseId,
      female: femaleCount,
      male: maleCount,
    })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.userId))
    .where(inArray(enrollments.courseId, courseIds))
    .groupBy(enrollments.courseId)
    .all();

  const all = db
    .select({ female: femaleCount, male: maleCount })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.userId))
    .where(inArray(enrollments.courseId, courseIds))
    .get();

  const byCourseId = new Map(perCourse.map((row) => [row.courseId, row]));

  return {
    all: { female: all?.female ?? 0, male: all?.male ?? 0 },
    byCourse: courseIds.map((courseId) => ({
      courseId,
      female: byCourseId.get(courseId)?.female ?? 0,
      male: byCourseId.get(courseId)?.male ?? 0,
    })),
  };
}

export function getInstructorAnalytics(
  instructorId: number
): InstructorAnalytics {
  const ownedCourses = db
    .select({ id: courses.id, title: courses.title, status: courses.status })
    .from(courses)
    .where(eq(courses.instructorId, instructorId))
    .orderBy(courses.title)
    .all();

  const courseIds = ownedCourses.map((course) => course.id);
  const hasCourses = courseIds.length > 0;

  const studentCounts = hasCourses
    ? getStudentCounts(courseIds)
    : new Map<number, number>();
  const secondsWatched = hasCourses
    ? getSecondsWatched(courseIds)
    : new Map<number, number>();
  const ratingAggregates = hasCourses
    ? getRatingAggregates(courseIds)
    : new Map<number, RatingAggregate>();
  const revenue = hasCourses
    ? getRevenue(courseIds)
    : new Map<number, number>();

  const totalRating: RatingAggregate = { sum: 0, count: 0 };
  let totalStudents = 0;
  let totalSecondsWatched = 0;
  let totalRevenueCents = 0;

  const courseAnalytics: CourseAnalytics[] = ownedCourses.map((course) => {
    const students = studentCounts.get(course.id) ?? 0;
    const watched = secondsWatched.get(course.id) ?? 0;
    const rating = ratingAggregates.get(course.id) ?? { sum: 0, count: 0 };
    const revenueCents = revenue.get(course.id) ?? 0;

    totalStudents += students;
    totalSecondsWatched += watched;
    totalRating.sum += rating.sum;
    totalRating.count += rating.count;
    totalRevenueCents += revenueCents;

    return {
      ...course,
      students,
      secondsWatched: watched,
      rating: toRatingSummary(rating),
      revenueCents,
    };
  });

  return {
    totals: {
      students: totalStudents,
      secondsWatched: totalSecondsWatched,
      rating: toRatingSummary(totalRating),
      revenueCents: totalRevenueCents,
    },
    courses: courseAnalytics,
    gender: getGenderBreakdown(courseIds),
  };
}
