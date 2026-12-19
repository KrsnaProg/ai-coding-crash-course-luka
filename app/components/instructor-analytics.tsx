import { Link } from "react-router";
import {
  BarChart3,
  CircleCheck,
  Clock,
  DollarSign,
  Plus,
  Star,
  Users,
} from "lucide-react";
import type {
  CompletionSummary,
  InstructorAnalytics,
  RatingSummary,
} from "~/services/instructorAnalyticsService";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { CourseStatusBadge } from "~/components/course-status-badge";
import { GenderDonutChart } from "~/components/gender-donut-chart";
import { CourseStatus } from "~/db/schema";
import { formatCurrency } from "~/lib/utils";

function formatRating(rating: RatingSummary) {
  if (rating.average === null) return "No reviews yet";
  return `${rating.average.toFixed(1)} (${rating.count} ${
    rating.count === 1 ? "rating" : "ratings"
  })`;
}

function formatCompletionRate(completion: CompletionSummary) {
  if (completion.rate === null) return "—";
  return `${Math.round(completion.rate * 100)}%`;
}

/**
 * Whole minutes, switching to hours with one decimal above 120 minutes,
 * e.g. 2700 → "45 min", 45000 → "12.5 h".
 */
function formatWatchTime(seconds: number) {
  const minutes = Math.round(seconds / 60);
  if (minutes <= 120) return `${minutes.toLocaleString("en-US")} min`;
  return `${(seconds / 3600).toFixed(1)} h`;
}

function SummaryCard({
  title,
  value,
  detail,
  icon,
}: {
  title: string;
  value: string;
  detail?: string;
  icon: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        {icon}
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
        {detail && (
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        )}
      </CardContent>
    </Card>
  );
}

export function InstructorAnalyticsView({
  analytics,
}: {
  analytics: InstructorAnalytics;
}) {
  const { totals, courses, gender } = analytics;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Dashboard</span>
      </nav>

      <div className="mb-8">
        <h1 className="text-3xl font-bold">Dashboard</h1>
        <p className="mt-1 text-muted-foreground">How your courses are doing</p>
      </div>

      {courses.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <BarChart3 className="mb-4 size-12 text-muted-foreground/50" />
          <h2 className="text-lg font-medium">No courses yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Create your first course to start seeing analytics.
          </p>
          <Link to="/instructor/new" className="mt-4">
            <Button>
              <Plus className="mr-2 size-4" />
              Create a course
            </Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-8">
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="grid content-start gap-4 sm:grid-cols-2 lg:col-span-2">
              <SummaryCard
                title="Students"
                value={totals.students.toLocaleString("en-US")}
                icon={<Users className="size-4 text-muted-foreground" />}
              />
              <SummaryCard
                title="Minutes watched"
                value={formatWatchTime(totals.secondsWatched)}
                icon={<Clock className="size-4 text-muted-foreground" />}
              />
              <SummaryCard
                title="Average rating"
                value={
                  totals.rating.average === null
                    ? "No reviews yet"
                    : totals.rating.average.toFixed(1)
                }
                detail={`${totals.rating.count} ${
                  totals.rating.count === 1 ? "rating" : "ratings"
                }`}
                icon={<Star className="size-4 text-muted-foreground" />}
              />
              <SummaryCard
                title="Completion rate"
                value={formatCompletionRate(totals.completion)}
                detail={`${totals.completion.completed} of ${totals.students} completed`}
                icon={<CircleCheck className="size-4 text-muted-foreground" />}
              />
              {/* Fifth card spans the row so the 2-column grid stays even. */}
              <div className="sm:col-span-2">
                <SummaryCard
                  title="Revenue"
                  value={formatCurrency(totals.revenueCents)}
                  icon={<DollarSign className="size-4 text-muted-foreground" />}
                />
              </div>
            </div>
            <GenderDonutChart gender={gender} courses={courses} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Courses</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="pb-2 font-medium">Course</th>
                    <th className="pb-2 text-right font-medium">Students</th>
                    <th className="pb-2 text-right font-medium">
                      Minutes watched
                    </th>
                    <th className="pb-2 text-right font-medium">Rating</th>
                    <th className="pb-2 text-right font-medium">
                      Completion rate
                    </th>
                    <th className="pb-2 text-right font-medium">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((course) => (
                    <tr key={course.id} className="border-b last:border-0">
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/instructor/${course.id}/students`}
                            className="font-medium hover:text-primary hover:underline"
                          >
                            {course.title}
                          </Link>
                          {course.status !== CourseStatus.Published && (
                            <CourseStatusBadge status={course.status} />
                          )}
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        {course.students.toLocaleString("en-US")}
                      </td>
                      <td className="py-3 text-right">
                        {formatWatchTime(course.secondsWatched)}
                      </td>
                      <td className="py-3 text-right">
                        {formatRating(course.rating)}
                      </td>
                      <td className="py-3 text-right">
                        {formatCompletionRate(course.completion)}
                      </td>
                      <td className="py-3 text-right">
                        {formatCurrency(course.revenueCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
