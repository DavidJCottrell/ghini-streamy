import { type FormEvent, useState } from 'react';
import { ApiFailure } from '../../api/client';
import { CodeField } from '../../ui/CodeField';
import { Field } from '../../ui/Field';
import { errorMessage } from '../../ui/feedback';
import { type Person, rememberedPeople } from './people';
import { useSignIn } from './session';

/** On a shared device, asks who it is first. Otherwise goes straight to the password. */
export function SignInPage() {
  const [people] = useState(rememberedPeople);
  const [person, setPerson] = useState<Person | 'someone-else' | null>(
    people.length > 1 ? null : (people[0] ?? 'someone-else'),
  );

  if (person === null) {
    return (
      <main className="who">
        <h1 className="visually-hidden">Who’s watching?</h1>
        {people.map((each) => (
          <button key={each.username} type="button" onClick={() => setPerson(each)}>
            {each.displayName}
          </button>
        ))}
      </main>
    );
  }
  return (
    <SignInForm
      person={person === 'someone-else' ? null : person}
      onSomeoneElse={() => setPerson('someone-else')}
    />
  );
}

function SignInForm({ person, onSomeoneElse }: { person: Person | null; onSomeoneElse: () => void }) {
  const signIn = useSignIn();
  const [typedName, setTypedName] = useState('');
  const [password, setPassword] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [codeNeeded, setCodeNeeded] = useState(false);
  const username = person?.username ?? typedName;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate(
      { username: username.trim(), password, ...(codeNeeded ? { phoneCode } : {}) },
      { onError: (error) => setCodeNeeded(codeNeeded || needsCode(error)) },
    );
  };

  return (
    <main className="auth">
      <h1 className="title">{person ? person.displayName : 'GhiniStreamy'}</h1>
      <form className="form" onSubmit={submit}>
        <Field
          label="Username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          // Still there for password managers when the name is already known.
          hidden={person !== null}
          value={username}
          onChange={(event) => setTypedName(event.target.value)}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {codeNeeded && (
          <CodeField
            label="Code from your phone"
            hint="Six digits, from the app you set up at home. On an iPhone that is Passwords."
            autoFocus
            value={phoneCode}
            onValue={setPhoneCode}
          />
        )}
        {signIn.error && !needsCode(signIn.error) && <p role="alert">{errorMessage(signIn.error)}</p>}
        <button type="submit" className="button button-main" disabled={signIn.isPending}>
          {signIn.isPending ? 'Signing in…' : 'Sign in'}
        </button>
        {person && (
          <button type="button" className="text-button" onClick={onSomeoneElse}>
            Someone else
          </button>
        )}
      </form>
    </main>
  );
}

/** The password was right, and only the code is missing. That is a next step rather than a mistake. */
const needsCode = (error: unknown) => error instanceof ApiFailure && error.code === 'phone_code_needed';
