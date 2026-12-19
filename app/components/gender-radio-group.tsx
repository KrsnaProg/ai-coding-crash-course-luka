import { genders } from "~/db/schema";
import { genderLabels } from "~/lib/gender";

const options = genders.map((value) => ({ value, label: genderLabels[value] }));

interface GenderRadioGroupProps {
  defaultValue?: string | null;
  invalid?: boolean;
}

export function GenderRadioGroup({
  defaultValue,
  invalid,
}: GenderRadioGroupProps) {
  return (
    <fieldset aria-invalid={invalid || undefined}>
      <legend className="mb-1.5 block text-sm font-medium">Gender</legend>
      <div className="flex gap-6">
        {options.map((option) => (
          <label key={option.value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="gender"
              value={option.value}
              defaultChecked={defaultValue === option.value}
              className="size-4 accent-primary"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
