export const tinyTasks = [
  'Find the tab playing music',
  'Rename final_final_v7',
  'Unsubscribe from my own thoughts',
  'Ask the printer how it feels',
  'Schedule a meeting with my plant',
  'Turn coffee into plausible plans',
  'Locate the other sock',
  'Give inbox zero a participation trophy',
  'Put “relax” on tomorrow’s list',
  'Tell the laundry we need space',
  'Close a tab. Open three more.',
  'Let the loading spinner finish its dance',
  'Water the plastic plant. Just in case.',
  'Negotiate with the snooze button',
  'Move this task to a nicer list',
  'Check if the fridge has new content',
  'Promote a snack to a full meal',
  'Reboot my sense of purpose',
  'Send “sounds good” with confidence',
  'Convince the cat I pay rent here',
  'Find the end of the fitted sheet',
  'Take a break from planning my breaks',
  'Give that chair its clothes back',
  'Tell the spreadsheet it’s doing great',
  'Remember why I entered this room',
  'Make eye contact with the unread emails',
  'Update the software. Emotionally.',
  'Accept cookies. Find actual cookies.',
  'Thank past me for absolutely nothing',
  'Circle back to the snack drawer',
  'Pretend the walk was for exercise',
  'Put the “pro” in procrastination',
  'Turn “quick question” into a novella',
  'Decline a meeting with my inner critic',
  'Let the dishes soak for one more era',
  'Give my browser tabs assigned seating',
  'Reply “no worries” with several worries',
  'Emotionally recover from “quick sync”',
  'Grieve the version of me with free time',
  'Forgive the unread email from March',
  'File existential dread under Admin',
  'Ask future me for an extension',
  'Have a tiny breakdown. As a treat.',
  'Cry in a spreadsheet-approved format',
  'Negotiate custody of the last brain cell',
  'Send motivation a missing-person report',
  'Tell Monday we should see other people',
  'Cancel my subscription to urgency',
  'Make peace with the fridge vegetables',
  'Find closure. In the browser.',
  'Schedule joy between the status updates',
  'Apologize to the gym membership',
  'Explain my calendar to a responsible adult',
  'Let the houseplant be the responsible adult',
  'Stop taking feedback from the laundry',
  'Let go of the article I will never read',
  'Accept that the good notebook is too good to use',
  'Stop saving nice things for a mythical Tuesday',
  'Tell the dentist I floss emotionally',
  'Decline an invitation from my anxiety',
  'Give the to-do list a to-do list',
  'Remember that a nap is not a moral failure',
  'Ask my shoulders to leave my ears',
  'Unclench something. Anything.',
  'Let the group chat mourn my absence',
  'Send a follow-up to my abandoned dreams',
  'Promote “barely functioning” to “resilient”',
  'Stop letting one email set the tone for my life',
  'Be the person my dog thinks I am',
  'Be someone my cat mildly tolerates',
  'Archive the person I was before lunch',
  'Put my feelings in a pivot table',
  'Ask the calendar why it is like this',
  'Rebrand the chaos as a creative process',
  'Stop treating rest like a stretch goal',
  'Have a boundary. Ruin someone’s afternoon.',
  'Try not to apologize to the automatic door',
  'Resist turning a hobby into a deliverable',
  'Unsubscribe from imaginary expectations',
  'Give myself a performance review: showed up',
  'Leave the family group chat emotionally',
  'Find the receipt for this adulthood',
  'Stop checking the parcel like it is a loved one',
  'Decide which pile is the clean pile',
  'Honor the banana that became a science project',
  'Return from a break without a new life crisis',
  'Remember why I opened the notes app',
  'Ask my nervous system to stop refreshing',
  'Let “good enough” sit in the nice chair',
  'Allow one small thing to remain unoptimized',
  'Put the overthinking on airplane mode',
  'Stop arguing with a shower conversation from 2017',
  'Give the last brain cell a paid holiday',
  'Trust the process. Ask which process.',
  'Say “living the dream” with convincing eyes',
  'Take “just checking in” personally, then recover',
  'Remember I am a person, not an overdue invoice',
  'Tell the task list it is not my manager',
  'Renegotiate the terms of being perceived',
  'Briefly experience a feeling without making a plan',
  'Give the emotional support water bottle a refill',
  'Stop confusing a full calendar with a full life',
  'Let tomorrow’s problem enjoy its last night off',
  'Be mildly impressed that I got this far',
];

export function shuffleTasks(excluded) {
  const bag = tinyTasks.filter((text) => !excluded.includes(text));
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

export function cardFlight() {
  const angle = ((-165 + Math.random() * 150) * Math.PI) / 180;
  const speed = 650 + Math.random() * 850;
  const duration = 650 + Math.random() * 430;
  const distance = (speed * duration) / 1000;
  const x = Math.cos(angle) * distance;
  const y = Math.sin(angle) * distance;
  const spin = (Math.random() > 0.5 ? 1 : -1) * (160 + Math.random() * 440);
  return {
    frames: [
      { transform: 'translate(0, 0) rotate(-8deg) scale(1)', opacity: 1 },
      {
        transform: `translate(${x * 0.35}px, ${y * 0.48}px) rotate(${spin * 0.35}deg) scale(1.08)`,
        opacity: 1,
        offset: 0.4,
      },
      {
        transform: `translate(${x}px, ${y}px) rotate(${spin}deg) scale(.55)`,
        opacity: 0,
      },
    ],
    timing: { duration, easing: 'cubic-bezier(.12,.55,.32,1)', fill: 'forwards' },
  };
}

export function taskFlight(width) {
  const flat = -width * 0.48;
  const extra = -width * (0.35 + Math.random() * 0.25);
  const angle = ((18 + Math.random() * 40) * Math.PI) / 180;
  const y = Math.abs(extra) * Math.tan(angle) * (Math.random() < 0.5 ? -1 : 1);
  const spin = (Math.random() < 0.5 ? -1 : 1) * (12 + Math.random() * 18);
  return {
    frames: [
      { transform: 'translate(0,0)', opacity: 0.7 },
      { transform: `translate(${flat}px,0)`, opacity: 0.6, offset: 0.48 },
      {
        transform: `translate(${flat + extra * 0.4}px,${y * 0.25}px) rotate(${spin * 0.35}deg)`,
        opacity: 0.35,
        offset: 0.73,
      },
      {
        transform: `translate(${flat + extra}px,${y}px) rotate(${spin}deg)`,
        opacity: 0,
      },
    ],
    timing: { duration: 580 + Math.random() * 200, easing: 'linear', fill: 'forwards' },
  };
}
