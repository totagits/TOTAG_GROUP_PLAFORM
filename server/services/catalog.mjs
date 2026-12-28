// Only public descriptions cross the API before payment.
export const areas = {
  digital: [
    "Professional digital services",
    "Put your experience to work.",
    "Send a vacancy or a business brief. Work with an editor, review the draft and collect your finished documents in one place.",
  ],
  training: [
    "AI training",
    "TOTAG Academy",
    "Practise with everyday tasks in Liberia. Start when payment is confirmed, pass the short knowledge checks and return to your saved progress on any device.",
  ],
  diaspora: [
    "Diaspora services",
    "See the details before you decide.",
    "Compare costs or request a local update from Liberia. You choose and pay suppliers directly. We document what we can verify.",
  ],
};
export const offers = [
  [
    "cv",
    "digital",
    "Job application",
    25,
    "One tailored CV and cover letter, one revision and Word-ready text plus PDF. First draft in two working days after your brief and payment.",
  ],
  [
    "profile",
    "digital",
    "Business profile",
    50,
    "Up to four pages and one revision. Supply approved facts and branding. First draft in three working days.",
  ],
  [
    "desk",
    "digital",
    "Monthly document support",
    100,
    "Four short documents in 30 days. Up to two pages and one revision each. No automatic renewal.",
  ],
  [
    "library","training","TOTAG Academy video pass",10,
    "Get 30 days from payment confirmation. Includes Monrovia Print Shop, seven short AI examples and new videos published during your pass. Renew manually after expiry. No automatic charges. Buy individual courses separately for quizzes and completion records.",
  ],
  [
    "basics",
    "training",
    "AI fundamentals",
    15,
    "Two core videos, two narrated print shop episodes, guided practice and two knowledge checks. Write a clear prompt and check a draft before sharing it.",
  ],
  [
    "practical",
    "training",
    "AI for everyday work",
    30,
    "Five video walkthroughs and four narrated print shop episodes with practice tasks covering quotations, supplier emails, CVs, costs and reports. Learn at your own pace.",
  ],
  [
    "team",
    "training",
    "Private team workshop",
    150,
    "One live two-hour online workshop for up to ten people. Agree the topic and date with the trainer before payment.",
  ],
  [
    "compare",
    "diaspora",
    "Supplier comparison",
    40,
    "Two or three written quotes, a one-page comparison and a 15-minute call. Allow two working days after complete documents and payment.",
  ],
  [
    "visit",
    "diaspora",
    "Site observation report",
    75,
    "One authorised visit up to 45 minutes. Dated photos where permitted and a written report. Agree travel costs separately before payment. No title or engineering opinions.",
  ],
  [
    "updates",
    "diaspora",
    "Monthly project updates",
    120,
    "Two remote calls, review of up to six receipts and one summary in 30 days. No automatic renewal or handling of vendor funds.",
  ],
].map(([sku, area, name, price, detail]) => ({
  sku,
  area,
  name,
  cents: price * 100,
  detail,
  course: ["basics", "practical"].includes(sku),
}));
// Fictional preview and test fixtures only. The API loads its own private content.
const lessons = [
  [
    "Give a useful brief",
    "A prompt is an instruction. Name the reader, the task, the facts and the format. When you leave out details, a fluent answer can hide guesses. Ask the tool to list missing information separately.",
    "Rewrite “Tell them about the meeting.” Use these facts only. A staff meeting will take place on Friday at 10 am in Room 2. Ask for a message under 40 words.",
    "Write a message under 40 words to staff about our Friday meeting at 10 am in Room 2. Use only these facts. Ask me for any missing details.",
    "Which instruction makes the result easier to check?",
    [
      "Make it impressive",
      "Use only the supplied facts and flag missing details",
      "Add likely details",
    ],
    1,
    "A fact boundary helps you spot invented information.",
  ],
  [
    "Protect information and check facts",
    "Treat an AI response like an unreviewed draft. Replace names and personal details with labels before practice. Compare every date, amount and promise to the source. Verify a policy with its issuing institution.",
    "A draft says “Report to Room 3 on Friday at 9 am.” Check it against the meeting brief, then practise correcting it without uploading a staff list.",
    "Both the time and room are wrong. Change them to 10 am and Room 2. Do not paste private contact lists.",
    "What belongs in a practice prompt?",
    ["A customer password", "A full patient record", "A fictional example"],
    2,
    "Fictional examples keep real personal details out of the exercise.",
  ],
  [
    "Turn notes into an email",
    "Lead with the action the reader should take. Give one deadline and one way to reply. Separate a tentative arrangement from a confirmed commitment.",
    "Create a subject and three sentences from these notes. A supplier quoted for 20 desks. Delivery was omitted. Ask for a revised quote by Friday.",
    "Subject — Delivery cost for 20 desks. Thank you for your quotation. Please include the cost of delivering all 20 desks. Could you send the revised total by Friday?",
    "What is missing from the quote?",
    ["Delivery charge", "Number of desks", "Supplier reply deadline"],
    0,
    "The request is for a delivered price. Never assume delivery is free.",
  ],
  [
    "Tailor a truthful application",
    "Start with the requirements in the job notice. Match each requirement to a real example. Use an action verb and describe the outcome only if supported.",
    "A vacancy asks for record keeping. An applicant checked invoices against delivery notes. Write one CV bullet. Do not add a percentage, job title or team size.",
    "Checked supplier invoices against delivery notes and recorded discrepancies for review. Keep the final clause only if the applicant confirms it.",
    "Which statement is supported by the supplied facts?",
    [
      "Led a team of 12",
      "Compared invoices with delivery notes",
      "Cut losses by 40%",
    ],
    1,
    "A strong application is specific and accurate.",
  ],
  [
    "Verify a sales report",
    "Recalculate the figures independently. Multiply units by price for each item, sum the sales and subtract listed expenses. A balance before rent and wages is not final profit.",
    "A shop sold eight items at US$5 and six at US$3. Listed costs were US$40. Draft a two-line report and identify one expense to check.",
    "Sales were US$40 + US$18 = US$58. US$18 remains after listed costs. Ask whether rent, wages and transport were included.",
    "How much remains after listed costs?",
    ["US$58", "US$40", "US$18"],
    2,
    "Sales less listed costs equal US$18.",
  ],
];
export function course(sku) {
  return sku === "basics"
    ? lessons.slice(0, 2)
    : sku === "practical"
      ? lessons
      : [];
}
export function lesson(sku, step, list = course(sku)) {
  if (!list.length || step < 0 || step > list.length)
    throw Error("Invalid lesson");
  if (step === list.length) return { complete: true, total: step };
  const [title, reading, exercise, example, question, choices] = list[step];
  return {
    step,
    total: list.length,
    title,
    reading,
    exercise,
    example,
    question,
    choices,
  };
}
