import sharp from "sharp";
const art = {
  lock: '<path d="M-26 0v-15a26 26 0 0 1 52 0V0"/><rect fill="#ffdf80" x="-40" y="-8" width="80" height="58" rx="13"/><circle cy="13" r="6" fill="#173f33"/><path d="M0 17v14"/>',
  shield:
    '<path fill="#fff" d="M0-46Q20-31 40-30V0Q40 31 0 49Q-40 31-40 0V-30Q-20-31 0-46Z"/><path d="M-17 0l13 13 22-26" stroke="#16865d" stroke-width="8"/>',
  gift: '<path d="M0-16C-53-19-23-64 0-16C51-19 25-64 0-16" fill="#ffdf80"/><rect x="-38" y="-9" width="76" height="52" rx="6" fill="#ff956e"/><rect x="-43" y="-19" width="86" height="19" rx="5" fill="#ffdf80"/><path d="M0-18V42"/>',
  letter:
    '<rect x="-47" y="-31" width="94" height="64" rx="12" fill="white"/><path d="M-43-25L0 6L43-25M-42 28L-13-4M42 28L13-4"/><circle cx="39" cy="-28" r="15" fill="#ff956e"/>',
  chat: '<path fill="#ffdf80" d="M-21 4q0-29 33-29h6q32 0 32 29q0 14-10 22l5 15-22-7H9q-30 0-30-30Z"/><path fill="white" d="M-48-8q0-32 35-32h8q36 0 36 32T-6 23h-12l-26 13 6-22q-10-7-10-22Z"/><path d="M-25-11H9M-25 1H-5"/>',
  celebrate:
    '<path fill="#ffe07e" d="M-32-32H32Q34 13 0 23Q-34 13-32-32ZM-32-24H-49Q-46 3-23 5M32-24H49Q46 3 23 5M0 23V41M-20 42H20"/><path d="M-12-6l9 9 14-16"/><path stroke="#ed7147" d="M-75-40l12 14M65 17l14 9M71-38l-9 13M-70 29l13-13"/>',
  notice:
    '<rect x="-34" y="-44" width="68" height="88" rx="9" fill="white"/><path d="M-18-22H18M-18-6H9M-18 10H1"/><circle cx="26" cy="23" r="24" fill="#ffa07a"/><path d="M26 12V24M26 33v1"/>',
  calendar:
    '<rect x="-42" y="-34" width="84" height="74" rx="10" fill="#fff"/><path d="M-42-11H42M-22-42V-23M22-42V-23"/><path stroke="#16865d" stroke-width="7" d="M-14 12l10 10L16 3"/>',
};
type Art = keyof typeof art;
const copy = {
  verify: [
    "Verify your email",
    "Enter this code to finish creating your GiveAgain account.",
    "letter",
    "",
  ],
  reset: [
    "Reset your password",
    "Enter this code on the password reset screen. If you didn’t request it, you can ignore this email.",
    "lock",
    "",
  ],
  verified: [
    "Your email is verified",
    "Complete your profile so people know who they’re sharing with.",
    "shield",
    "Finish setup",
  ],
  welcome: [
    "Welcome to GiveAgain",
    "Your profile is ready. Share an item, find something useful or explore what your community needs.",
    "gift",
    "Explore GiveAgain",
  ],
  login: [
    "New sign-in",
    "Your account was used to sign in to GiveAgain. If this wasn’t you, reset your password and review your sessions.",
    "shield",
    "Review account",
  ],
  password: [
    "Your password has changed",
    "If you didn’t make this change, reset your password immediately and contact our team.",
    "lock",
    "Get help",
  ],
  request: [
    "A new request",
    "Someone is interested in an item you shared. Review their request before arranging collection.",
    "letter",
    "Review request",
  ],
  accepted: [
    "Request accepted",
    "You can now agree on a safe time and place to collect the item.",
    "gift",
    "Arrange collection",
  ],
  declined: [
    "Request declined",
    "This item wasn’t allocated to you. You can still explore other items nearby.",
    "notice",
    "View request",
  ],
  cancelled: [
    "Request cancelled",
    "This request is no longer active. Open the request to see its latest status.",
    "notice",
    "View request",
  ],
  handover: [
    "Handover confirmed by one person",
    "Please confirm your side only once the item has changed hands.",
    "calendar",
    "Review handover",
  ],
  completed: [
    "Handover complete!",
    "Both sides have confirmed. Thank you for giving something useful another life.",
    "celebrate",
    "View handover",
  ],
  approved: [
    "Your organization is verified!",
    "Congratulations! Your verification badge is live. You can now publish needs and campaigns.",
    "celebrate",
    "Open dashboard",
  ],
  rejected: [
    "Verification declined",
    "We couldn’t approve your organization this time. Review your details and documents before resubmitting.",
    "notice",
    "Review profile",
  ],
  verification: [
    "Verification update",
    "Check your organization profile for the latest review status and any next steps.",
    "shield",
    "View profile",
  ],
  message: [
    "You have a new message",
    "Open your conversation to read and reply. Keep your communication on GiveAgain.",
    "chat",
    "Open conversation",
  ],
  collection: [
    "Collection details updated",
    "Check the latest collection details before you travel.",
    "calendar",
    "View collection",
  ],
  dispute: [
    "Collection issue reported",
    "Review the handover and contact support if you need assistance.",
    "notice",
    "View handover",
  ],
  reminder: [
    "Upcoming collection",
    "Your scheduled handover is coming up. Confirm the arrangements before you leave.",
    "calendar",
    "Check arrangements",
  ],
  expired: [
    "Listing closed",
    "The listing reached its closing date. Check your dashboard for the latest status.",
    "calendar",
    "View update",
  ],
  offerAccepted: [
    "Your offer was accepted",
    "Message the organization to arrange a safe handover.",
    "gift",
    "View offer",
  ],
  offerDeclined: [
    "Your offer was declined",
    "Thank you for offering to help. Your item remains private.",
    "notice",
    "View offer",
  ],
  offerWithdrawn: [
    "An offer was withdrawn",
    "The donor withdrew this offer. No collection is needed.",
    "notice",
    "View offer",
  ],
  offer: [
    "A new donation offer",
    "A community member has offered an item for your organization.",
    "gift",
    "Review offer",
  ],
  team: [
    "Team update",
    "Review the latest change to your organization’s team.",
    "letter",
    "View team",
  ],
  review: [
    "New review",
    "A member left feedback after a completed handover.",
    "chat",
    "View handover",
  ],
  activity: [
    "Account update",
    "There’s a new update on your GiveAgain account.",
    "notice",
    "View update",
  ],
} satisfies Record<string, [string, string, Art, string]>;
export const intents = Object.keys(copy) as (keyof typeof copy)[];
export type Intent = keyof typeof copy;
export type Mail = {
  to: string;
  intent: Intent;
  code?: string;
  detail?: string;
  link?: string;
};
const escape = (v: string) =>
  v
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const cache = new Map<Art, Buffer>();
async function illustration(key: Art) {
  const existing = cache.get(key);
  if (existing) return existing;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="280" viewBox="0 0 500 140"><rect width="500" height="140" rx="22" fill="${key === "notice" ? "#fff0db" : "#dcf7e9"}"/><circle cx="250" cy="76" r="64" fill="#fff" opacity=".58"/><g fill="none" stroke="#173f33" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M100 38h20m-10-10v20m268 53h18m-9-9v18"/><path fill="#ff926d" d="M385 57c-42-27-7-39 0-23 13-19 38 1 0 23Z"/><path fill="#ffdf80" d="M122 106l7-17 16-6-16-6-7-16-6 16-16 6 16 6Z"/><g transform="translate(250 70) rotate(-6)">${art[key]}</g></g></svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  cache.set(key, png);
  return png;
}
export async function renderMail(data: Mail, origin: string) {
  const [title, body, key, cta] = copy[data.intent];
  const path =
    data.link && /^\/[a-zA-Z0-9/_-]+$/.test(data.link)
      ? data.link
      : "/dashboard";
  const url = origin + path;
  const detail = data.detail?.slice(0, 180);
  const code = data.code;
  const text = [
    title,
    body,
    detail,
    code
      ? "Your GiveAgain code is " +
        code +
        ". It expires in 15 minutes. Never share it."
      : "",
    cta ? cta + " " + url : "",
    "GiveAgain",
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#f4f7f5;color:#163e31;font:16px/1.55 Urbanist,Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 10px"><table role="presentation" width="100%" style="max-width:560px;background:white;border-radius:26px" cellpadding="0" cellspacing="0"><tr><td style="padding:28px"><div style="font-size:24px;font-weight:bold;letter-spacing:-1px"><span style="color:#ff906d">♥</span> GiveAgain</div><img src="cid:art@giveagain" width="500" alt="" style="display:block;margin:24px auto;width:100%;max-width:500px;height:auto"><h1 style="font-size:29px;line-height:1.2;letter-spacing:-1px">${title}</h1><p>${body}</p>${detail ? `<p style="overflow-wrap:anywhere;color:#526a60">${escape(detail)}</p>` : ""}${code ? `<div style="background:#e7f8ee;text-align:center;font-size:32px;font-weight:bold;letter-spacing:5px;padding:16px;border-radius:16px">${escape(code)}</div><p>Expires in 15 minutes. Never share this code.</p>` : ""}${cta ? `<a href="${escape(url)}" style="display:inline-block;background:#153e31;color:white;padding:14px 24px;border-radius:40px;text-decoration:none;font-weight:bold">${cta} →</a>` : ""}<p style="font-size:13px;color:#64786f;margin:28px 0 0">GiveAgain · <a style="color:#16603e" href="${escape(origin)}/contact">Help &amp; support</a>${!code && data.intent !== "login" && data.intent !== "password" ? ` · <a style="color:#16603e" href="${escape(origin)}/settings">Notification settings</a>` : ""}</p></td></tr></table></td></tr></table></body></html>`;
  return {
    subject: "GiveAgain · " + title,
    text,
    html,
    attachments: [
      {
        filename: key + ".png",
        cid: "art@giveagain",
        content: await illustration(key),
        contentType: "image/png",
      },
    ],
  };
}
