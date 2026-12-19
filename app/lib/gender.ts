import { z } from "zod";
import { Gender } from "~/db/schema";

export const genderLabels: Record<Gender, string> = {
  [Gender.Female]: "Female",
  [Gender.Male]: "Male",
};

/** Form field rule shared by signup and settings. */
export const genderField = z.nativeEnum(Gender, {
  errorMap: () => ({ message: "Please select your gender" }),
});
