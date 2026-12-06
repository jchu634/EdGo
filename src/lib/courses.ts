import { Effect, type Schema } from "effect";
import { EdApiClient } from "@/src/lib/effect/edApiClient";
import type { EdApiFailure } from "@/src/lib/effect/errors";
import type { Course, CourseRoleName } from "@/src/lib/schema";
import {
  cacheCourseRoles,
  cacheCourses,
  setCurrentUser,
} from "@/src/lib/storage";
import { syncWidgetConfig } from "@/src/lib/widgets";

export type CourseT = Schema.Schema.Type<typeof Course>;

/**
 * Fetches the current user, courses, and course roles from Ed and updates
 * `courseCache`, current user metadata, and Android widget course config.
 */
export function refreshUserAndCourses(): Effect.Effect<
  CourseT[],
  EdApiFailure,
  EdApiClient
> {
  return EdApiClient.use((api) => api.getUserAndCourses()).pipe(
    Effect.map((response) => {
      const mappedCourses = response.courses.map((c) => c.course);
      mappedCourses.sort((a, b) => a.id - b.id);
      cacheCourses(mappedCourses);
      syncWidgetConfig(
        {
          courses: mappedCourses.map((c) => ({
            id: c.id,
            code: c.code,
            name: c.name,
            status: c.status,
          })),
        },
        { refresh: true },
      );
      const roles: Record<number, CourseRoleName> = {};
      for (const entry of response.courses) {
        roles[entry.course.id] = entry.role.role;
      }
      cacheCourseRoles(roles);
      setCurrentUser({
        id: response.user.id,
        name: response.user.name,
        email: response.user.email,
        avatar: response.user.avatar,
      });
      return mappedCourses;
    }),
  );
}
