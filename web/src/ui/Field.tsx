import { type InputHTMLAttributes, useId } from 'react';

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

export function Field({ label, hint, hidden, ...input }: Props) {
  const id = useId();
  return (
    <div className="field" hidden={hidden}>
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && (
        <p id={`${id}-hint`} className="secondary">
          {hint}
        </p>
      )}
    </div>
  );
}
