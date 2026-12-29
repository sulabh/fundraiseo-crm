// The letters we can send to a lead or a client. news = an advert: never to people who said "stop".
export type LetterKind = { id: string; name: string; news: boolean; title: string; lines: string[]; button?: string };
export const LETTERS: LetterKind[] = [
  { id: 'welcome', name: 'Pre-SignUp', news: false, title: 'Ready to raise funds with FundRaiseo?', lines: ['Thank you for connecting with us.', 'FundRaiseo helps founders get fundraising-ready: company papers, pitch deck, financial model, and the right investors.', 'Create your founder profile and our team will guide you step by step.'], button: 'See how it works' },
  { id: 'next_steps', name: 'Next Steps', news: false, title: 'Your next steps on FundRaiseo', lines: ['It was good to talk to you.', 'Please open your page on FundRaiseo and answer the first questions.', 'Then we look at your papers together.'], button: 'Open my page' },
  { id: 'checklist', name: 'Post SignUp', news: false, title: 'Welcome to FundRaiseo — your next steps', lines: ['Your FundRaiseo account is ready. Here is what to complete next:', '1. Complete the first questions. 2. Upload company papers (CIN, GST, DPIIT). 3. Tell us when you are ready for review.', 'We help you with each step.'], button: 'Start with the first one' },
  { id: 'class', name: 'Free class: a good pitch deck', news: true, title: 'A free class for founders', lines: ['Learn how to make a pitch deck that investors read to the end.', 'It is free, and it takes one hour.'], button: 'Keep a seat for me' },
  { id: 'news', name: 'News letter', news: true, title: 'News from FundRaiseo', lines: ['New help for founders this month: templates, reviews and meetings with investors.'], button: 'Read more' },
];
export const LETTERS_A_DAY = 300; // the email service allows 300 a day, for everything together
export const letterById = (id: string) => LETTERS.find((l) => l.id === id);
