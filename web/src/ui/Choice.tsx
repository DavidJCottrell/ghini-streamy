interface Props {
  label: string;
  checked: boolean;
  onChange: () => void;
  type?: 'checkbox' | 'radio';
  disabled?: boolean;
}

/** One pill in a row of things to pick from. */
export function Choice({ label, checked, onChange, type = 'checkbox', disabled }: Props) {
  return (
    <label className="choice">
      <input type={type} checked={checked} onChange={onChange} disabled={disabled} />
      {label}
    </label>
  );
}
