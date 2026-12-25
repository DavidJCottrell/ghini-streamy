import { Field } from '../../ui/Field';

export interface NewAccount {
  displayName: string;
  username: string;
  password: string;
}

export const emptyAccount: NewAccount = { displayName: '', username: '', password: '' };

interface Props {
  value: NewAccount;
  onChange: (value: NewAccount) => void;
}

/** The boxes for a new account, with the same limits as the server. */
export function AccountFields({ value, onChange }: Props) {
  return (
    <>
      <Field
        label="Name"
        name="name"
        autoComplete="off"
        required
        maxLength={40}
        value={value.displayName}
        onChange={(event) => onChange({ ...value, displayName: event.target.value })}
      />
      <Field
        label="Username"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        minLength={2}
        maxLength={32}
        pattern="[A-Za-z0-9._\-]+"
        title="Letters, numbers, dots, dashes and underscores"
        hint="For signing in. No spaces."
        value={value.username}
        onChange={(event) => onChange({ ...value, username: event.target.value })}
      />
      <Field
        label="Password"
        name="new-password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={200}
        hint="At least 8 characters."
        value={value.password}
        onChange={(event) => onChange({ ...value, password: event.target.value })}
      />
    </>
  );
}
