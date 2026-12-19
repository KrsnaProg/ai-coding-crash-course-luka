import { useState } from "react";
import { Cell, Pie, PieChart } from "recharts";
import type {
  CourseAnalytics,
  GenderBreakdown,
  GenderCounts,
} from "~/services/instructorAnalyticsService";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "~/components/ui/chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

const ALL_COURSES = "all";

const chartConfig = {
  female: { label: "Female", color: "var(--chart-1)" },
  male: { label: "Male", color: "var(--chart-2)" },
} satisfies ChartConfig;

const slices = ["female", "male"] as const;

function formatPercent(count: number, total: number) {
  return `${Math.round((count / total) * 100)}%`;
}

export function GenderDonutChart({
  gender,
  courses,
}: {
  gender: GenderBreakdown;
  courses: Pick<CourseAnalytics, "id" | "title">[];
}) {
  // Client-side state over data already loaded — no extra request.
  const [selected, setSelected] = useState(ALL_COURSES);

  const counts: GenderCounts =
    selected === ALL_COURSES
      ? gender.all
      : (gender.byCourse.find((c) => String(c.courseId) === selected) ?? {
          female: 0,
          male: 0,
        });
  const total = counts.female + counts.male;
  const data = slices.map((key) => ({ gender: key, count: counts[key] }));

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          Gender
        </CardTitle>
        <Select value={selected} onValueChange={setSelected}>
          <SelectTrigger className="h-8 w-44" aria-label="Course">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_COURSES}>All courses</SelectItem>
            {courses.map((course) => (
              <SelectItem key={course.id} value={String(course.id)}>
                {course.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col items-center justify-center">
        {total === 0 ? (
          <p className="py-12 text-sm text-muted-foreground">
            No students enrolled yet
          </p>
        ) : (
          <>
            <ChartContainer config={chartConfig} className="aspect-square h-48">
              <PieChart>
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent hideLabel nameKey="gender" />}
                />
                <Pie
                  data={data}
                  dataKey="count"
                  nameKey="gender"
                  innerRadius={50}
                  strokeWidth={4}
                >
                  {data.map((entry) => (
                    <Cell
                      key={entry.gender}
                      fill={`var(--color-${entry.gender})`}
                    />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
            <ul className="mt-2 flex gap-4 text-sm">
              {slices.map((key) => (
                <li key={key} className="flex items-center gap-1.5">
                  <span
                    className="size-2.5 rounded-sm"
                    style={{ backgroundColor: chartConfig[key].color }}
                  />
                  <span>{chartConfig[key].label}</span>
                  <span className="text-muted-foreground">
                    {formatPercent(counts[key], total)} ({counts[key]})
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
