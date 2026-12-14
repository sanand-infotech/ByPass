import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

type UserTable = Record<string, unknown>;

export interface CreateUserRequest {
  userData: UserTable;
  driversTable?: UserTable;
  passengersTable?: UserTable;
  desktopTable?: UserTable;
}

export type CreateUserService = (
  request: CreateUserRequest,
) => Promise<Record<string, unknown>>;

export function createUserService(
  client: SupabaseClient,
): CreateUserService {
  return async ({
    userData,
    driversTable,
    passengersTable,
    desktopTable,
  }) => {
    const userType = userData.user_type;
    if (
      userType !== "passenger" && userType !== "driver" &&
      userType !== "desktop"
    ) {
      throw new Error("Unsupported user type");
    }

    if (userType === "passenger" && !passengersTable) {
      throw new Error("passengersTable is required for passengers");
    }
    if (userType === "driver" && !driversTable) {
      throw new Error("driversTable is required for drivers");
    }
    if (userType === "desktop" && !desktopTable) {
      throw new Error("desktopTable is required for desktop users");
    }

    const password = generateRandomPassword(12);
    let userId: string;
    let email: string | undefined;

    if (userType === "passenger") {
      if (typeof userData.mobile !== "string" || !userData.mobile) {
        throw new Error("A passenger mobile number is required");
      }
      const { data, error } = await client.auth.admin.createUser({
        phone: userData.mobile,
        phone_confirm: false,
      });
      if (error) {
        throw error;
      }
      if (!data.user?.id) {
        throw new Error("User creation failed");
      }
      userId = data.user.id;
    } else {
      if (!isValidEmail(userData.email)) {
        throw new Error("Invalid Email");
      }
      email = userData.email;
      const { data, error } = await client.auth.signUp({
        email,
        password,
      });
      if (error) {
        throw error;
      }
      if (!data.user?.id) {
        throw new Error("User creation failed");
      }
      userId = data.user.id;
    }

    userData.uuid = userId;
    const userInsert = await client.from("users").insert(userData).select("*");
    if (userInsert.error) {
      await deleteCreatedUser(client, userId);
      throw userInsert.error;
    }

    let profileError: unknown = null;
    if (userType === "passenger") {
      passengersTable!.uuid = userId;
      const result = await client.from("passengers").insert([passengersTable!]);
      profileError = result.error;
    } else if (userType === "driver") {
      driversTable!.uuid = userId;
      const result = await client.from("drivers").insert([driversTable!]);
      profileError = result.error;
    } else {
      desktopTable!.uuid = userId;
      const result = await client.from("desktop").insert([desktopTable!]);
      profileError = result.error;
    }

    if (profileError) {
      const { error: cleanupError } = await client.from("users").delete().eq(
        "uuid",
        userId,
      );
      if (cleanupError) {
        console.error(
          "Could not remove partially created user profile",
          cleanupError,
        );
      }
      await deleteCreatedUser(client, userId);
      throw profileError;
    }

    return userType === "passenger"
      ? { phone: userData.mobile }
      : { email, pass: password };
  };
}

async function deleteCreatedUser(
  client: SupabaseClient,
  userId: string,
): Promise<void> {
  const { error } = await client.auth.admin.deleteUser(userId);
  if (error) {
    console.error("Could not remove partially created Auth user", error);
  }
}

function generateRandomPassword(length: number): string {
  const charset =
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()-_=+";
  const randomValues = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(
    randomValues,
    (value) => charset[value % charset.length],
  ).join("");
}

function isValidEmail(value: unknown): value is string {
  return typeof value === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
