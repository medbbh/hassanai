import { useEffect, useState } from 'react';
import { adminDb } from '../supabase.js';

/**
 * Shows the sign-in form until an allowed account is signed in: an admin by default.
 * The browser keeps the sign-in, so the form shows once. The database checks every action too.
 */
export default function AdminGate({ client = adminDb, check = 'is_admin', children }) {
  const [status, setStatus] = useState('checking');  // checking | out | in | offline
  const [note, setNote] = useState('');

  async function look() {
    setStatus('checking');
    const { data, error } = await client.auth.getSession();
    if (!data.session) {
      setStatus(error && error.name === 'AuthRetryableFetchError' ? 'offline' : 'out');
      return;
    }
    const allowed = await client.rpc(check);
    if (allowed.error) {  // a bad connection must not sign anyone out
      setStatus('offline');
      return;
    }
    if (allowed.data !== true) {
      setNote('this account cannot open this page');
      await client.auth.signOut();
      setStatus('out');
      return;
    }
    setStatus('in');
  }

  useEffect(() => { look(); }, []);

  async function signIn(event) {
    event.preventDefault();
    const form = new FormData(event.target);
    const { error } = await client.auth.signInWithPassword({
      email: form.get('email'), password: form.get('password'),
    });
    setNote(error ? error.message : '');
    if (!error) look();
  }

  async function signOut() {
    await client.auth.signOut();
    setStatus('out');
  }

  if (status === 'checking') return null;
  if (status === 'in') return children(signOut);
  if (status === 'offline') {
    return (
      <main className="page narrow center">
        <p className="note">ما فم كونيكسيوه</p>
        <button onClick={look}>مرة اخرى</button>
        <p><button className="link" onClick={signOut}>ادخل من جديد</button></p>
      </main>
    );
  }
  return (
    <main className="page narrow">
      <form className="stack" onSubmit={signIn}>
        <input name="email" type="email" placeholder="email" autoComplete="username" dir="ltr" required />
        <input name="password" type="password" placeholder="password" autoComplete="current-password" dir="ltr" required />
        <button>ادخل</button>
      </form>
      <p className="muted">{note}</p>
    </main>
  );
}
