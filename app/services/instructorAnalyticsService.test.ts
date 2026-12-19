import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the modules pick up our test db
import { getInstructorAnalytics } from "./instructorAnalyticsService";
import { createUser, updateUser } from "./userService";
import { enrollUser } from "./enrollmentService";
import { rateCourse } from "./courseRatingService";
import { createPurchase, createTeamPurchase } from "./purchaseService";
import { createModule } from "./moduleService";
import { createLesson } from "./lessonService";
import { markLessonComplete, markLessonInProgress } from "./progressService";
import { logWatchEvent } from "./videoTrackingService";

function createStudent(
  name: string,
  email: string,
  gender = schema.Gender.Female
) {
  return createUser(name, email, schema.UserRole.Student, null, gender);
}

function createCourse(
  title: string,
  slug: string,
  instructorId = base.instructor.id,
  status = schema.CourseStatus.Published
) {
  return testDb
    .insert(schema.courses)
    .values({
      title,
      slug,
      description: "Another course",
      salesCopy: "Sales copy for another course.",
      instructorId,
      categoryId: base.category.id,
      status,
    })
    .returning()
    .get();
}

function createLessons(courseId: number, count: number) {
  const mod = createModule(courseId, "Module", null);
  return Array.from({ length: count }, (_, i) =>
    createLesson(mod.id, `Lesson ${i + 1}`, null, null, null, null)
  );
}

function createVideoLesson(
  courseId: number,
  durationMinutes: number | null = 10
) {
  const mod = createModule(courseId, "Module", null);
  return createLesson(
    mod.id,
    "Video Lesson",
    null,
    "https://example.com/video.mp4",
    null,
    durationMinutes
  );
}

function courseEntry(
  analytics: ReturnType<typeof getInstructorAnalytics>,
  courseId: number
) {
  const entry = analytics.courses.find((c) => c.id === courseId);
  if (!entry) throw new Error(`Course ${courseId} missing from analytics`);
  return entry;
}

function genderFor(
  analytics: ReturnType<typeof getInstructorAnalytics>,
  courseId: number
) {
  const entry = analytics.gender.byCourse.find((c) => c.courseId === courseId);
  if (!entry) throw new Error(`Course ${courseId} missing from gender counts`);
  return { female: entry.female, male: entry.male };
}

describe("instructorAnalyticsService", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("students", () => {
    it("counts enrollments per course and totals them, counting a student in two courses twice", () => {
      const second = createCourse("Second Course", "second-course");
      const other = createStudent("Other Student", "other@example.com");

      enrollUser(base.user.id, base.course.id, false, false);
      enrollUser(other.id, base.course.id, false, false);
      enrollUser(base.user.id, second.id, false, false);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).students).toBe(2);
      expect(courseEntry(analytics, second.id).students).toBe(1);
      expect(analytics.totals.students).toBe(3);
    });
  });

  describe("minutes watched", () => {
    it("uses the furthest position reached per student and lesson", () => {
      const lesson = createVideoLesson(base.course.id);

      logWatchEvent(base.user.id, lesson.id, "play", 0);
      logWatchEvent(base.user.id, lesson.id, "pause", 240);
      logWatchEvent(base.user.id, lesson.id, "seek", 120);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).secondsWatched).toBe(240);
      expect(analytics.totals.secondsWatched).toBe(240);
    });

    it("does not double-count repeated events, but sums across students, lessons and courses", () => {
      const second = createCourse("Second Course", "second-course");
      const other = createStudent("Other Student", "other@example.com");
      const lessonA = createVideoLesson(base.course.id);
      const lessonB = createVideoLesson(base.course.id);
      const lessonC = createVideoLesson(second.id);

      // Same student, same lesson, same position several times → 300 once.
      logWatchEvent(base.user.id, lessonA.id, "pause", 300);
      logWatchEvent(base.user.id, lessonA.id, "pause", 300);
      logWatchEvent(base.user.id, lessonA.id, "ended", 300);
      logWatchEvent(other.id, lessonA.id, "pause", 60);
      logWatchEvent(base.user.id, lessonB.id, "pause", 90);
      logWatchEvent(base.user.id, lessonC.id, "pause", 30);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).secondsWatched).toBe(450);
      expect(courseEntry(analytics, second.id).secondsWatched).toBe(30);
      expect(analytics.totals.secondsWatched).toBe(480);
    });

    it("caps the furthest position at the lesson length", () => {
      const lesson = createVideoLesson(base.course.id, 5);

      logWatchEvent(base.user.id, lesson.id, "pause", 999);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).secondsWatched).toBe(300);
    });

    it("uses the raw position when the lesson has no duration", () => {
      const lesson = createVideoLesson(base.course.id, null);

      logWatchEvent(base.user.id, lesson.id, "pause", 999);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).secondsWatched).toBe(999);
    });
  });

  describe("rating", () => {
    it("gives the average and count per course, and averages the totals over individual ratings", () => {
      const second = createCourse("Second Course", "second-course");
      const s2 = createStudent("Student Two", "s2@example.com");
      const s3 = createStudent("Student Three", "s3@example.com");

      // Course 1: one 5-star rating. Course 2: 1, 2 and 3 stars (avg 2).
      rateCourse(base.user.id, base.course.id, 5);
      rateCourse(base.user.id, second.id, 1);
      rateCourse(s2.id, second.id, 2);
      rateCourse(s3.id, second.id, 3);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).rating).toEqual({
        average: 5,
        count: 1,
      });
      expect(courseEntry(analytics, second.id).rating).toEqual({
        average: 2,
        count: 3,
      });
      // (5 + 1 + 2 + 3) / 4 = 2.75 → 2.8, not (5 + 2) / 2 = 3.5
      expect(analytics.totals.rating).toEqual({ average: 2.8, count: 4 });
    });

    it("gives a null average for a course with no ratings", () => {
      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).rating).toEqual({
        average: null,
        count: 0,
      });
      expect(analytics.totals.rating).toEqual({ average: null, count: 0 });
    });
  });

  describe("revenue", () => {
    it("sums the amount actually paid, including team purchases", () => {
      const second = createCourse("Second Course", "second-course");
      const buyer = createStudent("Team Buyer", "buyer@example.com");

      createPurchase(base.user.id, base.course.id, 4999, "US");
      createPurchase(buyer.id, base.course.id, 1250, "IN"); // discounted PPP
      createTeamPurchase(buyer.id, second.id, 20000, "US", 5);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).revenueCents).toBe(6249);
      expect(courseEntry(analytics, second.id).revenueCents).toBe(20000);
      expect(analytics.totals.revenueCents).toBe(26249);
    });
  });

  describe("completion", () => {
    it("counts an enrollment as completed when every lesson in the course is completed", () => {
      const lessons = createLessons(base.course.id, 2);
      enrollUser(base.user.id, base.course.id, false, false);
      for (const lesson of lessons) markLessonComplete(base.user.id, lesson.id);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).completion).toEqual({
        completed: 1,
        rate: 1,
      });
    });

    it("doesn't count partial progress — some lessons completed, or in progress", () => {
      const [first, second] = createLessons(base.course.id, 2);
      const inProgress = createStudent("In Progress", "ip@example.com");
      enrollUser(base.user.id, base.course.id, false, false);
      enrollUser(inProgress.id, base.course.id, false, false);
      markLessonComplete(base.user.id, first.id);
      markLessonComplete(inProgress.id, first.id);
      markLessonInProgress(inProgress.id, second.id);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).completion).toEqual({
        completed: 0,
        rate: 0,
      });
    });

    it("gives no rate for a course with no enrollments", () => {
      createLessons(base.course.id, 1);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).completion).toEqual({
        completed: 0,
        rate: null,
      });
    });

    it("never counts a course with zero lessons as completed", () => {
      enrollUser(base.user.id, base.course.id, false, false);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).completion).toEqual({
        completed: 0,
        rate: 0,
      });
    });

    it("takes the overall rate across enrollments, not as an average of course rates", () => {
      // Course 1: 1 of 1 completed (100%). Course 2: 0 of 3 completed (0%).
      // Overall: 1 of 4 = 25%, not (100% + 0%) / 2 = 50%.
      const second = createCourse("Second Course", "second-course");
      const [lesson] = createLessons(base.course.id, 1);
      createLessons(second.id, 1);
      const s2 = createStudent("Student Two", "s2@example.com");
      const s3 = createStudent("Student Three", "s3@example.com");

      enrollUser(base.user.id, base.course.id, false, false);
      markLessonComplete(base.user.id, lesson.id);
      enrollUser(base.user.id, second.id, false, false);
      enrollUser(s2.id, second.id, false, false);
      enrollUser(s3.id, second.id, false, false);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, base.course.id).completion).toEqual({
        completed: 1,
        rate: 1,
      });
      expect(courseEntry(analytics, second.id).completion).toEqual({
        completed: 0,
        rate: 0,
      });
      expect(analytics.totals.completion).toEqual({
        completed: 1,
        rate: 0.25,
      });
    });
  });

  describe("gender", () => {
    it("counts female and male students per course", () => {
      const second = createCourse("Second Course", "second-course");
      const male = createStudent(
        "Male Student",
        "male@example.com",
        schema.Gender.Male
      );
      const female = createStudent("Female Student", "female@example.com");

      enrollUser(base.user.id, base.course.id, false, false); // female
      enrollUser(male.id, base.course.id, false, false);
      enrollUser(female.id, base.course.id, false, false);
      enrollUser(male.id, second.id, false, false);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(genderFor(analytics, base.course.id)).toEqual({
        female: 2,
        male: 1,
      });
      expect(genderFor(analytics, second.id)).toEqual({ female: 0, male: 1 });
    });

    it("counts a student enrolled in two courses once in the combined counts", () => {
      const second = createCourse("Second Course", "second-course");
      const male = createStudent(
        "Male Student",
        "male@example.com",
        schema.Gender.Male
      );

      enrollUser(base.user.id, base.course.id, false, false); // female
      enrollUser(base.user.id, second.id, false, false);
      enrollUser(male.id, second.id, false, false);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(analytics.gender.all).toEqual({ female: 1, male: 1 });
    });

    it("reflects a student's changed gender", () => {
      enrollUser(base.user.id, base.course.id, false, false);
      updateUser(
        base.user.id,
        base.user.name,
        base.user.email,
        null,
        schema.Gender.Male
      );

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(genderFor(analytics, base.course.id)).toEqual({
        female: 0,
        male: 1,
      });
      expect(analytics.gender.all).toEqual({ female: 0, male: 1 });
    });

    it("excludes students of other instructors' courses", () => {
      const otherInstructor = createUser(
        "Other Instructor",
        "other-instructor@example.com",
        schema.UserRole.Instructor,
        null,
        schema.Gender.Male
      );
      const foreign = createCourse(
        "Foreign Course",
        "foreign-course",
        otherInstructor.id
      );
      const male = createStudent(
        "Male Student",
        "male@example.com",
        schema.Gender.Male
      );
      enrollUser(base.user.id, base.course.id, false, false); // female
      enrollUser(male.id, foreign.id, false, false);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(analytics.gender.all).toEqual({ female: 1, male: 0 });
      expect(analytics.gender.byCourse.map((c) => c.courseId)).toEqual([
        base.course.id,
      ]);
    });
  });

  describe("ownership", () => {
    it("excludes other instructors' courses and the data on them", () => {
      const otherInstructor = createUser(
        "Other Instructor",
        "other-instructor@example.com",
        schema.UserRole.Instructor,
        null,
        schema.Gender.Male
      );
      const foreign = createCourse(
        "Foreign Course",
        "foreign-course",
        otherInstructor.id
      );
      enrollUser(base.user.id, foreign.id, false, false);
      rateCourse(base.user.id, foreign.id, 1);
      createPurchase(base.user.id, foreign.id, 9999, "US");
      const foreignLesson = createVideoLesson(foreign.id);
      logWatchEvent(base.user.id, foreignLesson.id, "pause", 120);

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(analytics.courses.map((c) => c.id)).toEqual([base.course.id]);
      expect(analytics.totals).toEqual({
        students: 0,
        secondsWatched: 0,
        rating: { average: null, count: 0 },
        completion: { completed: 0, rate: null },
        revenueCents: 0,
      });
    });
  });

  describe("course status", () => {
    it("includes draft and archived courses, with zeros for a draft", () => {
      const draft = createCourse(
        "Draft Course",
        "draft-course",
        base.instructor.id,
        schema.CourseStatus.Draft
      );
      const archived = createCourse(
        "Archived Course",
        "archived-course",
        base.instructor.id,
        schema.CourseStatus.Archived
      );

      const analytics = getInstructorAnalytics(base.instructor.id);

      expect(courseEntry(analytics, draft.id)).toEqual({
        id: draft.id,
        title: "Draft Course",
        status: schema.CourseStatus.Draft,
        students: 0,
        secondsWatched: 0,
        rating: { average: null, count: 0 },
        completion: { completed: 0, rate: null },
        revenueCents: 0,
      });
      expect(courseEntry(analytics, archived.id).status).toBe(
        schema.CourseStatus.Archived
      );
    });
  });

  describe("an instructor with no courses", () => {
    it("gets empty courses and zero totals", () => {
      const newInstructor = createUser(
        "New Instructor",
        "new-instructor@example.com",
        schema.UserRole.Instructor,
        null,
        schema.Gender.Male
      );

      const analytics = getInstructorAnalytics(newInstructor.id);

      expect(analytics).toEqual({
        totals: {
          students: 0,
          secondsWatched: 0,
          rating: { average: null, count: 0 },
          completion: { completed: 0, rate: null },
          revenueCents: 0,
        },
        courses: [],
        gender: { all: { female: 0, male: 0 }, byCourse: [] },
      });
    });
  });
});
