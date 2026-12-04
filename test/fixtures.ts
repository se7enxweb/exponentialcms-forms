/** Descriptions and forms the tests share. */
import { formFromClass, type FormDefinition, type FormsDescription } from '../src/index.js';

/** contentClasses of a kernel with the proposed informationCollector and constraints. */
export const DESCRIPTION: FormsDescription = {
  source: 'https://www.example.com/api/graphql',
  schemaHash: 'abc123',
  classes: [
    {
      identifier: 'folder',
      name: 'Folder',
      fields: [{ identifier: 'name', fieldName: 'name_field', name: 'Name', datatype: 'ezstring', required: true, informationCollector: false }],
    },
    {
      identifier: 'event_signup',
      name: 'Event sign-up',
      fields: [
        { identifier: 'title', name: 'Title', datatype: 'ezstring', required: true, informationCollector: false },
        { identifier: 'full_name', name: 'Full name', datatype: 'ezstring', required: true, informationCollector: true, constraints: { maxLength: 20 } },
        { identifier: 'email', name: 'Email', datatype: 'ezemail', required: true, informationCollector: true },
        { identifier: 'notes', name: 'Notes', datatype: 'eztext', required: false, informationCollector: true },
        { identifier: 'seats', name: 'Seats', datatype: 'ezinteger', required: true, informationCollector: true, constraints: { minValue: 1, maxValue: 4 } },
        { identifier: 'age', name: 'Age', datatype: 'ezinteger', required: false, informationCollector: true, constraints: { minValue: 18 } },
        { identifier: 'consent', name: 'I agree', datatype: 'ezboolean', required: true, informationCollector: true },
        { identifier: 'newsletter', name: 'Newsletter', datatype: 'ezboolean', required: false, informationCollector: true },
        { identifier: 'session', name: 'Session', datatype: 'ezselection', required: true, informationCollector: true, options: [{ id: 0, name: 'Morning' }, { id: 1, name: 'Afternoon' }] },
        { identifier: 'topics', name: 'Topics', datatype: 'ezselection', required: false, informationCollector: true, options: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: null }], constraints: { multiple: true, defaultValue: '2' } },
        { identifier: 'day', name: 'Day', datatype: 'ezdate', required: true, informationCollector: true },
        { identifier: 'arrival', name: 'Arrival', datatype: 'eztime', required: false, informationCollector: true },
        { identifier: 'leaving', name: 'Leaving', datatype: 'ezdatetime', required: false, informationCollector: true },
        { identifier: 'country', name: 'Country', datatype: 'ezcountry', required: false, informationCollector: true },
        { identifier: 'answer', name: 'Answer', datatype: 'ezoption', required: false, informationCollector: true },
        { identifier: 'captcha', name: 'Captcha', datatype: 'hcaptcha', required: true, informationCollector: true },
      ],
    },
  ],
};

/** contentClasses of Exponential 6.0.15: no informationCollector. */
export const STOCK_DESCRIPTION: FormsDescription = {
  classes: [
    {
      identifier: 'feedback_form',
      name: 'Feedback form',
      fields: [
        { identifier: 'name', fieldName: 'name_field', name: 'Name', datatype: 'ezstring', required: true },
        { identifier: 'description', name: 'Description', datatype: 'ezxmltext', required: false },
        { identifier: 'sender_name', name: 'Sender name', datatype: 'ezstring', required: true },
        { identifier: 'subject', name: 'Subject', datatype: 'ezstring', required: true },
        { identifier: 'message', name: 'Message', datatype: 'eztext', required: true },
        { identifier: 'email', name: 'Email', datatype: 'ezemail', required: true },
      ],
    },
    {
      identifier: 'ng_contact_form',
      name: 'Contact form',
      fields: [
        { identifier: 'sender_first_name', name: 'First name', datatype: 'ezstring', required: true },
        { identifier: 'sender_email', name: 'Email', datatype: 'ezemail', required: true },
        { identifier: 'gdpr_consent', name: 'Consent', datatype: 'ezboolean', required: true },
      ],
    },
  ],
};

function formOf(description: FormsDescription, identifier: string): FormDefinition {
  const c = description.classes.find((x) => x.identifier === identifier);
  const form = c ? formFromClass(c).form : null;
  if (!form) throw new Error(`no form ${identifier}`);
  return form;
}

export const SIGNUP = formOf(DESCRIPTION, 'event_signup');
export const FEEDBACK = formOf(STOCK_DESCRIPTION, 'feedback_form');

/** Values of SIGNUP that pass every rule. */
export const SIGNUP_VALID = {
  full_name: 'Ada Lovelace',
  email: 'ada@example.com',
  notes: '',
  seats: 2,
  age: null,
  consent: true,
  newsletter: false,
  session: [0],
  topics: [1, 2],
  day: '2026-12-24',
  arrival: '',
  leaving: '2026-12-24T18:30',
  country: ['DE'],
  answer: '',
} as const;

export const FEEDBACK_VALID = { sender_name: 'Ada', subject: 'Hello', message: 'A question.', email: 'ada@example.com' } as const;
