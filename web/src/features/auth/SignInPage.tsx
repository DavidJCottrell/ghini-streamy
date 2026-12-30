import { type FormEvent, useState } from 'react';
import { Field } from '../../ui/Field';
import { errorMessage } from '../../ui/feedback';
import { type Person, rememberedPeople } from './people';
import { SignUpForm } from './SignUpForm';
import { useSignIn } from './session';

/** On a shared device, asks who it is first. Otherwise goes straight to the password. */
export function SignInPage() {
  const [people] = useState(rememberedPeople);
  const [person, setPerson] = useState<Person | 'someone-else' | null>(
    people.length > 1 ? null : (people[0] ?? 'someone-else'),
  );
  const [creating, setCreating] = useState(false);

  if (creating) return <SignUpForm onBack={() => setCreating(false)} />;

  if (person === null) {
    return (
      <main className="who">
        <h1 className="visually-hidden">Who’s watching?</h1>
        {people.map((each) => (
          <button key={each.username} type="button" onClick={() => setPerson(each)}>
            {each.displayName}
          </button>
        ))}
        <button type="button" className="text-button who-create" onClick={() => setCreating(true)}>
          Create account
        </button>
      </main>
    );
  }
  return (
    <SignInForm
      person={person === 'someone-else' ? null : person}
      onSomeoneElse={() => setPerson('someone-else')}
      onCreate={() => setCreating(true)}
    />
  );
}

interface FormProps {
  person: Person | null;
  onSomeoneElse: () => void;
  onCreate: () => void;
}

function SignInForm({ person, onSomeoneElse, onCreate }: FormProps) {
  const signIn = useSignIn();
  const [typedName, setTypedName] = useState('');
  const [password, setPassword] = useState('');
  const username = person?.username ?? typedName;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    signIn.mutate({ username: username.trim(), password });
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
        {signIn.error && <p role="alert">{errorMessage(signIn.error)}</p>}
        <button type="submit" className="button button-main" disabled={signIn.isPending}>
          {signIn.isPending ? 'Signing in…' : 'Sign in'}
        </button>
        {person && (
          <button type="button" className="text-button" onClick={onSomeoneElse}>
            Someone else
          </button>
        )}
        <button type="button" className="text-button" onClick={onCreate}>
          Create account
        </button>
      </form>
    </main>
  );
}
