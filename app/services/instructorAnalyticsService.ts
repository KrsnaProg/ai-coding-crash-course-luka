import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "~/db";
import {
  courseRatings,
  courses,
  enrollments,
  Gender,
  genders,
  lessonProgress,
  lessons,
  LessonProgressStatus,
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

export type CompletionSummary = {
  /** Enrollments whose student has completed every lesson in the course. */
  completed: number;
  /** completed ÷ enrollments (0–1), or null when there are no enrollments. */
  rate: number | null;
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
  completion: CompletionSummary;
  /** Sum of amounts actually paid, in cents (team purchases included). */
  revenueCents: number;
};

export type CourseAnalytics = CourseMetrics & {
  id: number;
  title: string;
  status: CourseStatus;
};

export type GenderCounts = Record<Gender, number>;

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

function toCompletionSummary(
  completed: number,
  students: number
): CompletionSummary {
  return { completed, rate: students === 0 ? null : completed / students };
}

// An enrollment is completed when the student has a completed lesson-progress
// record for every lesson in the course. `enrollments.completedAt` is not used
// because nothing in the app sets it. A course with no lessons never completes.
function getCompletedCounts(courseIds: number[]) {
  const lessonCounts = db
    .select({
      courseId: modules.courseId,
      total: sql<number>`count(*)`.as("total"),
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(inArray(modules.courseId, courseIds))
    .groupBy(modules.courseId)
    .as("lesson_counts");

  const completedByStudent = db
    .select({
      userId: lessonProgress.userId,
      courseId: modules.courseId,
      done: sql<number>`count(distinct ${lessonProgress.lessonId})`.as("done"),
    })
    .from(lessonProgress)
    .innerJoin(lessons, eq(lessonProgress.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .where(
      and(
        inArray(modules.courseId, courseIds),
        eq(lessonProgress.status, LessonProgressStatus.Completed)
      )
    )
    .groupBy(lessonProgress.userId, modules.courseId)
    .as("completed_by_student");

  const rows = db
    .select({ courseId: enrollments.courseId, count: sql<number>`count(*)` })
    .from(enrollments)
    .innerJoin(lessonCounts, eq(lessonCounts.courseId, enrollments.courseId))
    .innerJoin(
      completedByStudent,
      and(
        eq(completedByStudent.userId, enrollments.userId),
        eq(completedByStudent.courseId, enrollments.courseId)
      )
    )
    .where(
      and(
        inArray(enrollments.courseId, courseIds),
        eq(completedByStudent.done, lessonCounts.total)
      )
    )
    .groupBy(enrollments.courseId)
    .all();

  return new Map(rows.map((row) => [row.courseId, row.count]));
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
  // Furthest position reached by each student in each lesson of these
  // courses, so repeated events for the same student and lesson are counted
  // once. Filtering to the courses here keeps the grouping off other
  // instructors' events.
  const furthest = db
    .select({
      courseId: modules.courseId,
      durationMinutes: lessons.durationMinutes,
      furthestSeconds: sql<number>`max(${videoWatchEvents.positionSeconds})`.as(
        "furthest_seconds"
      ),
    })
    .from(videoWatchEvents)
    .innerJoin(lessons, eq(lessons.id, videoWatchEvents.lessonId))
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .where(inArray(modules.courseId, courseIds))
    .groupBy(videoWatchEvents.userId, videoWatchEvents.lessonId)
    .as("furthest");

  const rows = db
    .select({
      courseId: furthest.courseId,
      total: sql<number>`sum(
        case
          when ${furthest.durationMinutes} is null then ${furthest.furthestSeconds}
          else min(${furthest.furthestSeconds}, ${furthest.durationMinutes} * 60)
        end
      )`,
    })
    .from(furthest)
    .groupBy(furthest.courseId)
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

function emptyGenderCounts(): GenderCounts {
  return Object.fromEntries(
    genders.map((gender) => [gender, 0])
  ) as GenderCounts;
}

function getGenderBreakdown(courseIds: number[]): GenderBreakdown {
  const studentsByGender = sql<number>`count(distinct ${users.id})`;

  const perCourse = db
    .select({
      courseId: enrollments.courseId,
      gender: users.gender,
      count: studentsByGender,
    })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.userId))
    .where(inArray(enrollments.courseId, courseIds))
    .groupBy(enrollments.courseId, users.gender)
    .all();

  const overall = db
    .select({ gender: users.gender, count: studentsByGender })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.userId))
    .where(inArray(enrollments.courseId, courseIds))
    .groupBy(users.gender)
    .all();

  const all = emptyGenderCounts();
  for (const row of overall) all[row.gender] = row.count;

  const byCourseId = new Map(
    courseIds.map((courseId) => [courseId, emptyGenderCounts()])
  );
  for (const row of perCourse) {
    byCourseId.get(row.courseId)![row.gender] = row.count;
  }

  return {
    all,
    byCourse: courseIds.map((courseId) => ({
      courseId,
      ...byCourseId.get(courseId)!,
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

  // `inArray` with an empty list is pointless work, so skip the queries.
  if (courseIds.length === 0) {
    return {
      totals: {
        students: 0,
        secondsWatched: 0,
        rating: toRatingSummary({ sum: 0, count: 0 }),
        completion: toCompletionSummary(0, 0),
        revenueCents: 0,
      },
      courses: [],
      gender: { all: emptyGenderCounts(), byCourse: [] },
    };
  }

  const studentCounts = getStudentCounts(courseIds);
  const secondsWatched = getSecondsWatched(courseIds);
  const ratingAggregates = getRatingAggregates(courseIds);
  const revenue = getRevenue(courseIds);
  const completedCounts = getCompletedCounts(courseIds);

  const totalRating: RatingAggregate = { sum: 0, count: 0 };
  let totalStudents = 0;
  let totalSecondsWatched = 0;
  let totalRevenueCents = 0;
  let totalCompleted = 0;

  const courseAnalytics: CourseAnalytics[] = ownedCourses.map((course) => {
    const students = studentCounts.get(course.id) ?? 0;
    const watched = secondsWatched.get(course.id) ?? 0;
    const rating = ratingAggregates.get(course.id) ?? { sum: 0, count: 0 };
    const revenueCents = revenue.get(course.id) ?? 0;
    const completed = completedCounts.get(course.id) ?? 0;

    totalStudents += students;
    totalSecondsWatched += watched;
    totalRating.sum += rating.sum;
    totalRating.count += rating.count;
    totalRevenueCents += revenueCents;
    totalCompleted += completed;

    return {
      ...course,
      students,
      secondsWatched: watched,
      rating: toRatingSummary(rating),
      completion: toCompletionSummary(completed, students),
      revenueCents,
    };
  });

  return {
    totals: {
      students: totalStudents,
      secondsWatched: totalSecondsWatched,
      rating: toRatingSummary(totalRating),
      completion: toCompletionSummary(totalCompleted, totalStudents),
      revenueCents: totalRevenueCents,
    },
    courses: courseAnalytics,
    gender: getGenderBreakdown(courseIds),
  };
}
