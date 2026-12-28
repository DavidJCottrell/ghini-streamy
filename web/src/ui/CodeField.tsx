import type { ComponentProps } from 'react';
import { Field } from './Field';

interface Props extends Omit<ComponentProps<typeof Field>, 'value' | 'onChange'> {
  value: string;
  onValue: (code: string) => void;
}

/** For the six digits a phone shows. An iPhone offers to fill them in. */
export function CodeField({ onValue, ...field }: Props) {
  return (
    <Field
      name="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      required
      pattern="[0-9]{6}"
      title="Six digits"
      onChange={(event) => onValue(event.target.value.replace(/\D/g, '').slice(0, 6))}
      {...field}
    />
  );
}
