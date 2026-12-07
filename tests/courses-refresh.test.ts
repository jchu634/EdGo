import { Effect, Layer } from "effect";
import { refreshUserAndCourses } from "@/src/lib/courses";
import {
  EdApiClient,
  type EdApiClientShape,
} from "@/src/lib/effect/edApiClient";
import {
  clearCourseCache,
  getCachedCourse,
  getCachedCourseCategory,
  getCachedCourseRole,
  getCurrentUserSummary,
  initStorage,
} from "@/src/lib/storage";

jest.mock("@/src/lib/widgets", () => ({
  syncWidgetConfig: jest.fn(),
}));

import { syncWidgetConfig } from "@/src/lib/widgets";

describe("refreshUserAndCourses after clearCourseCache", () => {
  beforeAll(async () => {
    await initStorage();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    clearCourseCache();
  });

  test("repopulates course metadata, category list, roles, user profile, and widget config after a purge", async () => {
    expect(getCachedCourse(101)).toBeNull();
    expect(getCachedCourseCategory(101)).toBeNull();
    expect(getCachedCourseRole(101)).toBeNull();

    const mockApiLayer = Layer.succeed(EdApiClient, {
      getUserAndCourses: () =>
        Effect.succeed({
          user: {
            id: 7,
            name: "Ada Lovelace",
            email: "ada@example.edu",
            avatar: null,
          },
          courses: [
            {
              course: {
                id: 202,
                code: "CS202",
                name: "Algorithms",
                year: "2026",
                session: "S1",
                status: "active",
                settings: {
                  discussion: {
                    sortable_feed: true,
                    thread_numbers: true,
                    readonly: false,
                    categories: [{ name: "Exams", subcategories: [] }],
                  },
                  theme: {
                    logo: "",
                    background: "#ffffff",
                    foreground: "#000000",
                  },
                  role_labels: {
                    student: "Student",
                    mentor: "Mentor",
                    tutor: "Tutor",
                    staff: "Staff",
                    admin: "Admin",
                  },
                },
              },
              role: { role: "student" as const },
            },
            {
              course: {
                id: 101,
                code: "CS101",
                name: "Intro CS",
                year: "2026",
                session: "S1",
                status: "active",
                settings: {
                  discussion: {
                    sortable_feed: true,
                    thread_numbers: true,
                    readonly: false,
                    categories: [
                      { name: "General", subcategories: [] },
                      { name: "Labs", subcategories: [] },
                    ],
                  },
                  theme: {
                    logo: "",
                    background: "#ffffff",
                    foreground: "#000000",
                  },
                  role_labels: {
                    student: "Student",
                    mentor: "Mentor",
                    tutor: "Tutor",
                    staff: "Staff",
                    admin: "Admin",
                  },
                },
              },
              role: { role: "staff" as const },
            },
          ],
        }),
    } as unknown as EdApiClientShape);

    const courses = await Effect.runPromise(
      refreshUserAndCourses().pipe(Effect.provide(mockApiLayer)),
    );

    // Sorted by course id ascending
    expect(courses.map((c) => c.id)).toEqual([101, 202]);

    // Categories, roles, and user profile restored immediately for thread colours & chips
    expect(getCachedCourse(101)?.code).toBe("CS101");
    expect(getCachedCourseCategory(101)?.map((c) => c.name)).toEqual([
      "General",
      "Labs",
    ]);
    expect(getCachedCourseRole(101)).toBe("staff");
    expect(getCachedCourseRole(202)).toBe("student");
    expect(getCurrentUserSummary()?.name).toBe("Ada Lovelace");
    expect(syncWidgetConfig).toHaveBeenCalledWith(
      {
        courses: [
          { id: 101, code: "CS101", name: "Intro CS", status: "active" },
          { id: 202, code: "CS202", name: "Algorithms", status: "active" },
        ],
      },
      { refresh: true },
    );
  });
});
