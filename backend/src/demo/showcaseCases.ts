// The browser chooses an ID. Only these fictional questions can reach generation.
export const cases = {
  payment: {
    subject: 'Payment failed with E4021',
    body: 'The checkout declined my card. How can I finish the purchase?',
    approved: ['fix-01', 'fix-03'],
    example: 'Please check that your billing postcode matches the one on file with your bank. If you see a pending charge, check its status before trying again.',
  },
  signin: {
    subject: 'I changed phones and cannot sign in',
    body: 'I lost access to my old device. How do I get a login code?',
    approved: ['fix-04', 'fix-05'],
    example: 'Try a saved recovery code to access your account. If you do not have one, contact support for identity verification before replacing your authenticator.',
  },
  unknown: {
    subject: 'Does the office have bicycle parking?',
    body: 'I would like to cycle to my appointment tomorrow.',
    approved: [],
    example: '',
  },
};
export type CaseId = keyof typeof cases;
export const dataset = 'support-52fd57aed9761e01';

// Always available, including before the operator seeds the database.
export const exampleFixes: Record<string, {subject: string; body: string}> = {
  'fix-01': { subject: 'Card declined with E4021', body: 'Match the billing postcode to the address held by the card issuer.' },
  'fix-03': { subject: 'Checkout shows a pending payment', body: 'Check for a pending charge before attempting another payment.' },
  'fix-04': { subject: 'Lost access to the authenticator', body: 'Use an unused recovery code, then enroll the replacement device.' },
  'fix-05': { subject: 'No recovery codes after changing phones', body: 'Contact support for identity verification before resetting two-factor authentication.' },
};
