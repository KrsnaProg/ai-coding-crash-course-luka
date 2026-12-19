import { Gender } from "~/db/schema";

const options = [
  { value: Gender.Female, label: "Female" },
  { value: Gender.Male, label: "Male" },
];

interface GenderRadioGroupProps {
  defaultValue?: string | null;
  invalid?: boolean;
  required?: boolean;
}

export function GenderRadioGroup({
  defaultValue,
  invalid,
  required,
}: GenderRadioGroupProps) {
  return (
    <fieldset aria-invalid={invalid || undefined}>
      <legend className="mb-1.5 block text-sm font-medium">Gender</legend>
      <div className="flex gap-6">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex items-center gap-2 text-sm"
          >
            <input
              type="radio"
              name="gender"
              value={option.value}
              defaultChecked={defaultValue === option.value}
              required={required}
              className="size-4 accent-primary"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
