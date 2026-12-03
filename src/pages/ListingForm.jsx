import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { createListing, newListingId } from '../data/listings';
import { PHOTO_ACCEPT, PHOTO_HINT, prepareListingPhoto } from '../data/photos';
import {
  CATEGORIES,
  CONDITIONS,
  TIME_SLOTS,
} from '../data/listingOptions';
import { usePickupAreas } from '../data/pickupAreas';
import { todayString, validateListing } from '../data/listingValidation';

// Lend (L1), Sell (S1), and Give (G1) forms.
const FORM_TEXT = {
  lend: { title: 'Lend an Item', button: 'Continue', failed: 'This item could not be listed. Please try again.' },
  sell: { title: 'Sell an Item', button: 'Continue', failed: 'This item could not be published. Please try again.' },
  give: { title: 'Give Away an Item', button: 'Next', failed: 'This item could not be listed. Please try again.' },
};

const EMPTY_VALUES = {
  price: '',
  title: '',
  category: '',
  condition: '',
  pickupAreaId: '',
  availableFrom: '',
  availableUntil: '',
  timeSlot: '',
  photo: null,
};

function FieldError({ message }) {
  if (!message) return null;
  return <p className="error field-error" role="alert">{message}</p>;
}

function SelectField({ id, label, value, options, error, onChange }) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(id, event.target.value)}>
        <option value="">Select {label.toLowerCase()}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      <FieldError message={error} />
    </>
  );
}

const toOptions = (list) => list.map((item) => ({ value: item, label: item }));

export default function ListingForm({ type }) {
  const text = FORM_TEXT[type];
  const pickupAreas = usePickupAreas();
  const [values, setValues] = useState(EMPTY_VALUES);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const photoPickRef = useRef(0);
  const listingIdRef = useRef(null);
  const { user } = useAuth();
  const navigate = useNavigate();

  function setField(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  // PH1–PH3 / #100: compress the photo as soon as it is picked and preview the
  // compressed result, which is exactly what will be saved and shown to others.
  async function handlePhotoChange(event) {
    const input = event.target;
    const file = input.files[0];
    const pick = ++photoPickRef.current;
    setField('photo', null);
    setErrors((current) => ({ ...current, photo: '' }));
    if (!file) {
      setProcessingPhoto(false);
      return;
    }

    setProcessingPhoto(true);
    try {
      const dataUrl = await prepareListingPhoto(file);
      if (pick !== photoPickRef.current) return;
      setField('photo', dataUrl);
    } catch (error) {
      if (pick !== photoPickRef.current) return;
      // Clear the choice so a bad photo can't be submitted.
      input.value = '';
      setErrors((current) => ({ ...current, photo: error.message }));
    } finally {
      if (pick === photoPickRef.current) setProcessingPhoto(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validateListing(values, type);
    setErrors(nextErrors);
    setSubmitError('');
    if (Object.keys(nextErrors).length > 0) return;

    // On failure, stay on the form and keep what was entered (L1.14–L1.16).
    setSubmitting(true);

    // PH4 / #100: the photo was already compressed and checked when it was picked.
    const photoUrl = values.photo;

    // L1.14 / S1.18 / G1.15: offline saves never finish, so stop waiting and show the error.
    if (!navigator.onLine) {
      setSubmitError(text.failed);
      setSubmitting(false);
      return;
    }

    if (!listingIdRef.current) {
      listingIdRef.current = newListingId();
    }

    // NF9: after 15 seconds, stop the save. If a write was already sent, wait for
    // its real result so the page never shows a failure for a saved listing.
    const save = { aborted: false, committing: false };
    const saving = createListing(type, values, user, photoUrl, listingIdRef.current, save);
    saving.catch(() => {});
    let timer;
    const timedOut = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), 15000);
    });

    try {
      let listingId = await Promise.race([saving, timedOut]);
      if (listingId === null) {
        save.aborted = true;
        if (!save.committing) {
          throw new Error('Saving timed out');
        }
        listingId = await saving;
      }
      navigate(`/listings/${listingId}/confirmation`, {
        state: { photoPreview: photoUrl },
      });
    } catch (error) {
      console.error('Could not save listing:', error);
      setSubmitError(text.failed);
      setSubmitting(false);
    } finally {
      clearTimeout(timer);
    }
  }

  return (
    <main className="page">
      <h1>{text.title}</h1>
      <form className="listing-form" onSubmit={handleSubmit} noValidate>
        {type === 'sell' && (
          <>
            <label htmlFor="price">Price ($)</label>
            <input
              id="price"
              type="text"
              inputMode="decimal"
              value={values.price}
              onChange={(event) => setField('price', event.target.value)}
            />
            <FieldError message={errors.price} />
          </>
        )}

        <label htmlFor="title">Item name</label>
        <input
          id="title"
          type="text"
          value={values.title}
          onChange={(event) => setField('title', event.target.value)}
        />
        <FieldError message={errors.title} />

        <SelectField
          id="category"
          label="Category"
          value={values.category}
          options={toOptions(CATEGORIES)}
          error={errors.category}
          onChange={setField}
        />
        <SelectField
          id="condition"
          label="Condition"
          value={values.condition}
          options={toOptions(CONDITIONS)}
          error={errors.condition}
          onChange={setField}
        />
        <SelectField
          id="pickupAreaId"
          label="Pickup area"
          value={values.pickupAreaId}
          options={pickupAreas.map((area) => ({ value: area.id, label: area.name }))}
          error={errors.pickupAreaId}
          onChange={setField}
        />

        <label htmlFor="availableFrom">Available start date</label>
        <input
          id="availableFrom"
          type="date"
          min={todayString()}
          value={values.availableFrom}
          onChange={(event) => setField('availableFrom', event.target.value)}
        />
        <FieldError message={errors.availableFrom} />

        <label htmlFor="availableUntil">Available end date</label>
        <input
          id="availableUntil"
          type="date"
          min={values.availableFrom || todayString()}
          value={values.availableUntil}
          onChange={(event) => setField('availableUntil', event.target.value)}
        />
        <FieldError message={errors.availableUntil} />

        <SelectField
          id="timeSlot"
          label="Available time slot"
          value={values.timeSlot}
          options={toOptions(TIME_SLOTS)}
          error={errors.timeSlot}
          onChange={setField}
        />

        {/* Photo upload (Issue #7, PH1–PH4) */}
        <label htmlFor="photo">Photo</label>
        <input
          id="photo"
          type="file"
          accept={PHOTO_ACCEPT}
          aria-describedby="photo-hint"
          onChange={handlePhotoChange}
        />
        <p id="photo-hint" className="field-hint">{PHOTO_HINT}</p>
        <FieldError message={errors.photo} />
        {processingPhoto && <p role="status">Processing photo…</p>}
        {values.photo && (
          <img className="photo-preview" src={values.photo} alt="Preview of the photo other students will see" />
        )}

        {submitError && <p className="error" role="alert">{submitError}</p>}
        <button type="submit" className="listing-submit" disabled={submitting || processingPhoto}>
          {submitting ? 'Saving…' : text.button}
        </button>
      </form>
    </main>
  );
}
