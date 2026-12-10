import { createClient } from '@supabase/supabase-js';

// public by design: row level security protects the data. Never put the secret key here.
const URL = 'https://lxzhcmuptorimbsoinfh.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_itgQp_ho3bTWxiQg-u14MQ_QDgaRFpt';

// visitors (anonymous sign-in)
export const db = createClient(URL, PUBLISHABLE_KEY);
// the organizer, with its own storage so signing in does not replace the visitor on the same browser
export const adminDb = createClient(URL, PUBLISHABLE_KEY, { auth: { storageKey: 'hassan-admin' } });
// the person who records, signed in on their own phone
export const readerDb = createClient(URL, PUBLISHABLE_KEY, { auth: { storageKey: 'hassan-reader' } });

/** The address of a file in the public "photos" bucket. */
export function photoUrl(path) {
  return db.storage.from('photos').getPublicUrl(path).data.publicUrl;
}

let signingIn = null;

async function signIn() {
  const { data } = await db.auth.getSession();
  if (data.session) return data.session.user.id;
  const result = await db.auth.signInAnonymously();
  if (result.error) throw result.error;
  return result.data.session.user.id;
}

/** The visitor's user id, signing in anonymously the first time. */
export function ensureVisitor() {
  if (!signingIn) {
    signingIn = signIn().catch(error => {
      signingIn = null;
      throw error;
    });
  }
  return signingIn;
}
