import { useId } from "react";

interface ConsentBoxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}

/** Never ticked in advance: agreeing is something a person does. */
export function ConsentBox({ checked, onChange, children }: ConsentBoxProps) {
  const id = useId();
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-card p-4">
      <input
        id={id}
        type="checkbox"
        required
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-6 shrink-0 cursor-pointer accent-foreground"
      />
      <label htmlFor={id} className="cursor-pointer text-[15px] leading-6">
        {children}
      </label>
    </div>
  );
}
