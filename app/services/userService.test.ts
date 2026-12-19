import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import { Gender, UserRole } from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the module picks up our test db
import { createUser, getUserById, updateUser } from "./userService";

describe("userService", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("createUser", () => {
    it("saves the chosen gender", () => {
      const created = createUser(
        "Ada",
        "ada@example.com",
        UserRole.Student,
        null,
        Gender.Female
      );

      expect(getUserById(created.id)?.gender).toBe("female");
    });
  });

  describe("updateUser", () => {
    it("changes the stored gender along with the name", () => {
      const created = createUser(
        "Sam",
        "sam@example.com",
        UserRole.Student,
        null,
        Gender.Male
      );

      updateUser(
        created.id,
        "Samantha",
        "sam@example.com",
        null,
        Gender.Female
      );

      const updated = getUserById(created.id);
      expect(updated?.name).toBe("Samantha");
      expect(updated?.gender).toBe("female");
    });
  });

  describe("seedBaseData", () => {
    it("gives its users a gender", () => {
      expect(getUserById(base.user.id)?.gender).toBe("female");
      expect(getUserById(base.instructor.id)?.gender).toBe("male");
    });
  });
});
