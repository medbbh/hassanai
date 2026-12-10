import { useEffect, useState } from 'react';
import { adminDb, photoUrl } from '../supabase.js';
import { useInterval } from '../hooks.js';

const LONGEST_SIDE = 900;  // pixels: small files keep the free plan's storage and traffic low

/** The names typed in one box, separated by commas. */
function splitNames(text) {
  return text.split(/[،,|\n]+/).map(name => name.trim()).filter(Boolean);
}

/** A smaller JPEG copy of the chosen picture. The copy also drops the camera's hidden details, like the place. */
async function shrink(file) {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const paper = canvas.getContext('2d');
  paper.fillStyle = '#fff';  // behind see-through pictures
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.8));
}

/** A file name that tells nothing about the answer. */
function randomName() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('') + '.jpg';
}

/** The photo game on the admin page: wrong answers to accept, new photos, and the list. */
export default function PhotoAdmin() {
  const [photos, setPhotos] = useState([]);
  const [misses, setMisses] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadPhotos() {
    const { data, error } = await adminDb.from('photos').select('id, path, names, credit, source, active').order('id');
    if (error) setNote(error.message);
    else setPhotos(data);
  }
  async function loadMisses() {
    const { data, error } = await adminDb.from('photo_misses').select('photo_id, answer, times')
      .order('times', { ascending: false }).limit(50);
    if (!error) setMisses(data);
  }
  useEffect(() => {
    loadPhotos();
    loadMisses();
  }, []);
  useInterval(loadMisses, 15000);

  async function add(event) {
    event.preventDefault();
    const form = event.target;
    const values = new FormData(form);
    const names = splitNames(values.get('names'));
    if (names.length === 0) {
      setNote('اكتب اسم التصويرة');
      return;
    }
    setBusy(true);
    setNote('');
    try {
      const small = await shrink(values.get('file'));
      const path = randomName();
      const bucket = adminDb.storage.from('photos');
      const upload = await bucket.upload(path, small, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (upload.error) throw upload.error;
      const saved = await adminDb.from('photos')
        .insert({ path, names, credit: values.get('credit').trim(), source: values.get('source').trim() });
      if (saved.error) {
        await bucket.remove([path]);
        throw saved.error;
      }
      form.reset();
      loadPhotos();
    } catch (error) {
      setNote(error.message);
    }
    setBusy(false);
  }

  async function change(photo, values) {
    const { error } = await adminDb.from('photos').update(values).eq('id', photo.id);
    setNote(error ? error.message : '');
    loadPhotos();
  }

  function rename(event, photo) {
    event.preventDefault();
    const names = splitNames(new FormData(event.target).get('names'));
    if (names.length > 0) change(photo, { names });
  }

  async function remove(photo) {
    if (!window.confirm('امسح تصويرة ' + photo.names[0] + '؟')) return;
    const { error } = await adminDb.from('photos').delete().eq('id', photo.id);
    if (!error) await adminDb.storage.from('photos').remove([photo.path]);
    setNote(error ? error.message : '');
    loadPhotos();
    loadMisses();
  }

  async function accept(miss) {
    const { error } = await adminDb.rpc('photo_accept', { photo: miss.photo_id, word: miss.answer });
    setNote(error ? error.message : '');
    loadPhotos();
    loadMisses();
  }

  async function reject(miss) {
    const { error } = await adminDb.from('photo_misses').delete()
      .eq('photo_id', miss.photo_id).eq('answer', miss.answer);
    setNote(error ? error.message : '');
    loadMisses();
  }

  return (
    <section>
      <h2>أجوبة التصاور</h2>
      {misses.map(miss => {
        const photo = photos.find(one => one.id === miss.photo_id);
        if (!photo) return null;
        return (
          <div className="bubble photo-row" key={miss.photo_id + ' ' + miss.answer}>
            <img src={photoUrl(photo.path)} alt="" loading="lazy" />
            <div>
              {miss.answer} {miss.times > 1 && '× ' + miss.times}
              <small>{photo.names.join('، ')}</small>
              <div className="actions">
                <button onClick={() => accept(miss)}>صحيح ✓</button>
                <button className="danger" onClick={() => reject(miss)}>امسح</button>
              </div>
            </div>
          </div>
        );
      })}

      <h2>تصويرة جديدة</h2>
      <form className="stack" onSubmit={add}>
        <input name="file" type="file" accept="image/*" required />
        <input name="names" placeholder="الأسماء، بيناتهم فاصلة" required />
        <input name="credit" placeholder="photographer, license" dir="ltr" />
        <input name="source" type="url" placeholder="source link (https://...)" dir="ltr" />
        <button disabled={busy}>ضيف</button>
      </form>
      <p className="note" role="status">{note}</p>

      <h2>التصاور ({photos.length})</h2>
      {photos.map(photo => (
        <div className={photo.active ? 'bubble photo-row' : 'bubble photo-row hidden-photo'} key={photo.id}>
          <img src={photoUrl(photo.path)} alt="" loading="lazy" />
          <div>
            {/* a new key after a change shows the saved names again */}
            <form className="row-form" key={photo.names.join('|')} onSubmit={event => rename(event, photo)}>
              <input name="names" defaultValue={photo.names.join('، ')} aria-label="الأسماء" />
              <button className="small">احفظ</button>
            </form>
            <small dir="ltr">{photo.credit}</small>
            <div className="actions">
              <button className="quiet" onClick={() => change(photo, { active: !photo.active })}>
                {photo.active ? 'خبيها' : 'ظهرها'}
              </button>
              <button className="danger" onClick={() => remove(photo)}>امسح</button>
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}
