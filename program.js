/* =============================================================================
   program.js — the training PLAN, as data.
   =============================================================================
   This file contains no logic, only information: the phases, the warm-up, and
   the exercises for Workout A and B (with sets, reps, loads and form cues).
   app.js reads it to build the screens, so this is the easiest file to edit.

   WHAT YOU CAN SAFELY CHANGE
   - Any text in quotes ('...'): names, bullet points, cue wording.
   - Numbers such as sets, reps, and loads.
   - Add / remove / reorder exercises inside a workout's `exercises` list.

   THINGS TO KEEP IN MIND
   - Keep the commas and quotes. A missing comma anywhere breaks the whole app
     (open the browser console to see the error message).
   - To put an apostrophe inside text use a curly one (’) as this file does, or
     wrap that string in double quotes.
   - Each exercise `id` must be unique and must never change once you have
     logged sessions: saved sessions find their exercise by this id.
   - Past sessions keep their own copy of names and numbers, so editing here
     never rewrites your history.

   This is a plain global (no modules/imports) so the app also works when opened
   straight from a file (file://). app.js is loaded after this file and uses the
   global `PROGRAM` defined below.
   ============================================================================= */
const PROGRAM = {
  // The four session types. The short code (A, B, MIN, WALK) is what gets saved
  // in your logs; the text on the right is what you see on screen.
  types: {
    A: 'Workout A',
    B: 'Workout B',
    MIN: 'Minimum-Dose Fallback',
    WALK: 'Walk / Mobility',
  },

  // The three training phases, covering weeks 1-12 with no gaps.
  //   id      - 1, 2 or 3. app.js uses it to pick the matching default load from
  //             each exercise's `loads` list, and phase 1 has special rules
  //             (sets capped at 3, RIR 3) coded in buildExercises().
  //   weeks   - [first week, last week] this phase covers.
  //   name    - full name shown in the "Phase N rules" panel.
  //   short   - short name shown in the header badge ("Week 3 · On-Ramp").
  //   bullets - the rules text shown in that panel and on the Guide tab.
  phases: [
    {
      id: 1, weeks: [1, 4], name: 'Neural & Tendon On-Ramp', short: 'On-Ramp',
      bullets: [
        '2–3 days/week, 2–3 sets per exercise, ~3 RIR.',
        '2–3 s lowering tempo.',
        'Start lunges / split squats at BW and presses / rows at 15 lb.',
        'Use 20 lb only if 15 reps stay smooth at 3 RIR.',
      ],
    },
    {
      id: 2, weeks: [5, 8], name: 'Hypertrophy & Unilateral Build', short: 'Build',
      bullets: [
        '3 days/week, 3–4 working sets, push compounds to 1–2 RIR.',
        'Double progression: BW → 15 lb → 20 lb once you hit the top of the rep range cleanly AND recover within 24 h.',
      ],
    },
    {
      id: 3, weeks: [9, 12], name: 'Consolidation & Ceiling Options', short: 'Consolidate',
      bullets: [
        '3 days/week, 1–2 RIR.',
        'Progress via 3–4 s lowering tempos, unilateral variations, or extra sets.',
        'Do that once 20 lb reaches 20–30 clean reps on floor presses / rows.',
      ],
    },
  ],

  // Text for the Minimum-Dose Fallback card on the Guide tab. (How the session
  // itself is built — first 4 exercises, 2 sets — is coded in app.js.)
  minDose: {
    name: 'Minimum-Dose Fallback (disrupted weeks)',
    bullets: [
      '1–2 hard sets of Exercises 1–4 (~20 min), or just 2 days that week (A–B).',
      'Counts toward the weekly strength total — a short session beats none.',
    ],
  },

  // The pain-monitoring rule shown on the Guide tab. Display text only; the
  // actual 0-5 / 6+ thresholds used by the joint check-in live in app.js
  // (see jointAlert).
  silbernagel: {
    name: 'Silbernagel 24-Hour Rule',
    bullets: [
      'Up to 5/10 mild discomfort is acceptable during or after a session if it is not worsening.',
      'No sharp catching or pinching.',
      'It must settle within 24 hours — no new swelling or warmth.',
      'If any of that fails: hold the load (slightly stiff) or deload volume and load next time (worse / swelling).',
    ],
  },

  // The red-flag list. Shown in the banner at the top of every screen and on the
  // Guide tab. One line per item.
  redFlags: [
    'Joint warmth or swelling',
    'Locking or giving way',
    'Sharp groin pinching with lost hip internal rotation',
    'Sudden scapular winging or arm weakness',
    'Neurological or systemic signs (numbness, tingling, new weakness, fever, feeling unwell)',
  ],

  // The 5-minute warm-up. Each item has:
  //   name  - title        dose  - how much to do (text only, not used in maths)
  //   how   - list of step-by-step instructions (one string per step/paragraph)
  //   focus - the yellow "Focus & guardrails" safety note
  warmup: [
    {
      name: 'Brisk March or Low-Impact Step-Jacks', dose: '90 seconds',
      how: ['March briskly in place pumping your arms, or step side-to-side with a gentle arm swing — no jumping or pounding.'],
      focus: 'Raises heart rate and tissue temperature smoothly. Stop if knees or hips feel irritated.',
    },
    {
      name: 'Wall Arm Sweeps / Foam-Roller Wall Slides', dose: '1 × 10 slow reps',
      how: ['Stand or lightly brace against a wall with forearms/hands contacting it. Glide your arms upward slowly, letting the shoulder blades protract and rotate upward smoothly.'],
      focus: 'Wakes up the serratus anterior. Don’t shrug your ears into your neck or arch your lower back.',
    },
    {
      name: 'Gentle Door-Frame Pec Stretch + Shoulder Circles', dose: '2–3 × 20 s/side (optional)',
      how: ['Place a forearm lightly on a doorway frame with the elbow slightly below shoulder height. Step gently forward until you feel a mild stretch across the front of the chest, then follow with smooth shoulder circles.'],
      focus: 'Keep it mild — never force a deep or painful stretch. Brief prep only, not a replacement for pulling strength.',
    },
    {
      name: 'Glute Bridge with Controlled Pause', dose: '1 × 10',
      how: ['Lie on your back, knees bent, feet flat hip-width apart. Lightly brace your abs and press through your heels to lift your hips until shoulders-to-knees is a straight line. Pause 1–2 s squeezing the glutes, then lower slowly.'],
      focus: 'Avoid flaring your ribs or hyperextending your lower back at the top.',
    },
    {
      name: 'McGill Bird-Dog', dose: '1 × 5/side',
      how: ['Start on hands and knees, hands under shoulders and knees under hips. Brace your midsection as if preparing for a light tap, then slowly extend one arm forward and the opposite leg back without letting the hips twist or the lower back sag.'],
      focus: 'Think “reach long, stay quiet and level” rather than kicking high. Reset cleanly between reps.',
    },
  ],

  // The two workouts. Each has a title, subtitle and an ordered `exercises` list.
  // Order matters: Minimum-Dose sessions use only the FIRST FOUR exercises.
  //
  // FIELDS OF AN EXERCISE (annotated on the first one, a1_rdl, below):
  //   id        - unique, permanent key (see note at the top of the file)
  //   name      - full name on the exercise card
  //   short     - short name used on compact History cards
  //   dose      - the prescription as text, e.g. '3 × 10–15/side' (display only)
  //   target    - effort target as text, e.g. '2 RIR' (display only)
  //   sets      - number of sets pre-filled in the form
  //   reps      - [low, high] rep range; the form pre-fills the LOW number
  //   repLabel  - label for the reps counter ('Reps' or 'Reps / side')
  //   extra     - OPTIONAL second movement in the same card (e.g. side plank).
  //               { label, sets, reps: [low, high] } gets its own two counters
  //   loads     - default load for [phase 1, phase 2, phase 3]; use 'BW' for
  //               bodyweight. The Log tab's load buttons are BW / 15 lb / 20 lb
  //               (anything else shows the custom text box)
  //   rir       - default "reps in reserve" ('1', '2', '3' or '3+') for phases 2-3
  //   how       - step-by-step instructions list (the "Form & Cues" panel)
  //   focus     - the yellow "Focus & guardrails" note
  workouts: {
    A: {
      title: 'Workout A', subtitle: 'Hinge + Horizontal Push/Pull',
      exercises: [
        {
          id: 'a1_rdl', name: 'B-Stance or Single-Leg Dumbbell RDL', short: 'RDL',
          dose: '3 × 10–15/side', target: '2 RIR', sets: 3, reps: [10, 15], repLabel: 'Reps / side',
          loads: ['15 lb', '15 lb', '20 lb'], rir: '2',
          how: [
            'Hold a dumbbell in each hand in front of your thighs.',
            'B-stance: stagger the back foot slightly behind on its toes for balance, keeping ~80–90% of your weight on the front leg. Single-leg: float the back leg slightly.',
            'Push your hips straight back with a soft knee and flat/neutral spine until you feel a stretch in the front hamstring/glute, then drive the hips forward to stand.',
          ],
          focus: 'Lower over 2–3 seconds. Keep the dumbbells close to your legs and stop before your lower back rounds.',
        },
        {
          id: 'a2_press', name: 'Neutral-Grip Dumbbell Floor Press', short: 'Floor press',
          dose: '3 × 12–20', target: '1–2 RIR', sets: 3, reps: [12, 20], repLabel: 'Reps',
          loads: ['15 lb', '15 lb', '20 lb'], rir: '2',
          how: [
            'Lie on a mat/floor, knees bent and feet planted, holding dumbbells with palms facing each other (neutral grip).',
            'Lower your elbows at roughly 45° from your torso until the backs of your upper arms lightly touch the floor, then press smoothly back up.',
          ],
          focus: 'The floor limits shoulder extension and protects the front of the shoulder. Keep shoulder blades set back/down rather than rolling forward at lockout.',
        },
        {
          id: 'a3_row', name: 'One-Arm Supported Dumbbell Row', short: '1-arm row',
          dose: '4 × 12–20/side', target: '1–2 RIR', sets: 4, reps: [12, 20], repLabel: 'Reps / side',
          loads: ['15 lb', '15 lb', '20 lb'], rir: '2',
          how: [
            'Brace one hand and the same-side knee (or a staggered stance) on a sturdy bench, couch or table with a flat back and neutral neck.',
            'Pull the dumbbell in your other hand toward your hip pocket — lead with the elbow and smoothly draw the shoulder blade back — then lower over 2–3 seconds.',
          ],
          focus: 'Don’t jerk with the torso or shrug toward your ear. Aim for clean upper-back/lat work, especially on the left side.',
        },
        {
          id: 'a4_lunge', name: 'Reverse Lunge', short: 'Reverse lunge',
          dose: '3 × 8–15/side', target: '2 RIR', sets: 3, reps: [8, 15], repLabel: 'Reps / side',
          loads: ['BW', '15 lb', '15 lb'], rir: '2',
          how: [
            'Stand tall (dumbbells at your sides, goblet, or bodyweight).',
            'Step one foot straight back into a long stride, lowering the back knee smoothly while the front shin stays fairly vertical and the torso is slightly hinged forward.',
            'Push through the front foot to return to standing.',
          ],
          focus: 'Generally gentler on patellofemoral knee load than forward lunges. Shorten depth or hold a wall/counter if your knee is tender or your front hip pinches.',
        },
        {
          id: 'a5_pushup', name: 'Standard or Knee Push-Up Plus', short: 'Push-up plus',
          dose: '2 × 8–15', target: '2–3 RIR', sets: 2, reps: [8, 15], repLabel: 'Reps',
          loads: ['BW', 'BW', 'BW'], rir: '3',
          how: [
            'Start in a high plank or knee-plank on a firm floor, hands under shoulders.',
            'Do a controlled push-up (or hold straight arms). At the top, push your upper back smoothly away from the floor so the shoulder blades spread around the ribcage, then return to neutral.',
          ],
          focus: 'Keep your neck relaxed and core braced. Use a stable floor (not a wobble board or a high wall angle) to favor serratus anterior over upper-trap takeover.',
        },
        {
          id: 'a6_ypull', name: 'Prone Y-Raise / Band Pull-Apart + Side Plank', short: 'Y-raise / pull-apart + side plank',
          dose: '3 × 12–15 + 2 × 20–30 s/side', target: '2–3 RIR', sets: 3, reps: [12, 15], repLabel: 'Reps',
          // Example of `extra`: this card also gets a second pair of counters
          // for the side plank (2 sets of 20-30 seconds per side).
          extra: { label: 'Side plank (sec / side)', sets: 2, reps: [20, 30] },
          loads: ['BW', 'BW', 'BW'], rir: '3',
          how: [
            'Prone Y-raise: lie face down with arms in a “Y” (thumbs up, bodyweight/very light). Band pull-apart: stand holding a light band at shoulder height and pull apart using your mid/lower back and rear shoulders.',
            'Side plank: lie on your side with the elbow directly under the shoulder (knees bent to regress, legs straight to progress), lift the hips into a straight line and hold steady.',
          ],
          focus: 'Keep your neck long. Don’t let lower-back arch take over in the plank or the Y-raise.',
        },
      ],
    },

    // Workout B has the same structure as A (see the field guide above).
    B: {
      title: 'Workout B', subtitle: 'Split-Squat + Scapular/Rotator Cuff',
      exercises: [
        {
          id: 'b1_split', name: 'Dumbbell Split Squat (or 10-cm Step-Up)', short: 'Split squat',
          dose: '3 × 10–16/side', target: '1–2 RIR', sets: 3, reps: [10, 16], repLabel: 'Reps / side',
          loads: ['BW', '15 lb', '15 lb'], rir: '2',
          how: [
            'Split squat: stand in a staggered stance (front foot forward, back foot on its toes). Lower straight down until the front thigh reaches a comfortable depth without pain, then press up.',
            'Step-up: step onto a low, sturdy step (~10 cm / ~4 in), drive through the top foot, and step down under control.',
          ],
          focus: 'Track the front knee cleanly over the middle toes. Cap depth well above any front-hip pinch or knee ache.',
        },
        {
          id: 'b2_press', name: 'Neutral-Grip DB Floor Press (or Push-Up)', short: 'Floor press / push-up',
          dose: '3 × 10–18', target: '1–2 RIR', sets: 3, reps: [10, 18], repLabel: 'Reps',
          loads: ['15 lb', '15 lb', '20 lb'], rir: '2',
          how: [
            'Use the neutral-grip floor press (as in Workout A), or a controlled push-up with hands slightly wider/comfortable and elbows ~45°.',
          ],
          focus: 'Default to the neutral-grip floor press if push-ups bother the front of your left shoulder.',
        },
        {
          id: 'b3_row', name: 'Two-Arm Bent-Over DB Row (Neutral Grip)', short: '2-arm row',
          dose: '4 × 12–20', target: '1–2 RIR', sets: 4, reps: [12, 20], repLabel: 'Reps',
          loads: ['15 lb', '15 lb', '20 lb'], rir: '2',
          how: [
            'Hinge your hips back with a flat spine and soft knees, palms facing inward.',
            'Pull both dumbbells toward your lower ribs/waist, pause briefly squeezing your back, and lower in 2–3 seconds.',
          ],
          focus: 'Keep your core braced and back flat. If your lower back tires before your upper back, lighten the load or support one hand on a surface.',
        },
        {
          id: 'b4_bridge', name: 'Single-Leg Glute Bridge (or Banded Lateral Walk)', short: 'SL bridge / lateral walk',
          dose: '3 × 12–15/side', target: '2 RIR', sets: 3, reps: [12, 15], repLabel: 'Reps / side',
          loads: ['BW', 'BW', 'BW'], rir: '2',
          how: [
            'Single-leg glute bridge: lie on your back with one knee bent and foot planted, lift the other leg slightly, and drive through the planted heel to lift your hips without arching the lower back.',
            'Banded lateral walk: put a mini-band above the knees or around the ankles, sit slightly into a mini-squat, and step sideways smoothly without letting the knees cave inward.',
          ],
          focus: 'Targets the posterolateral hip/glute stabilizers that support knee alignment and take stress off the front of the hip.',
        },
        {
          id: 'b5_proneer', name: 'Prone Horizontal Abduction w/ ER + Band ER', short: 'Prone abduction + band ER',
          dose: '3 × 12–15 + 2 × 15/side', target: '2–3 RIR', sets: 3, reps: [12, 15], repLabel: 'Reps / side',
          extra: { label: 'Band ER (reps / side)', sets: 2, reps: [15, 15] },
          loads: ['BW', 'BW', 'BW'], rir: '3',
          how: [
            'Prone horizontal abduction with ER: lie face down with one arm reaching out at ~90° to your side, thumb pointing up/slightly back, and lift smoothly without shrugging your neck.',
            'Band external rotation: keep your elbow tucked lightly at your side (90° bend) and rotate your forearm outward against light band tension.',
          ],
          focus: 'Keep resistance light — these are control and posterior-shoulder/rotator-cuff drills, not heavy max-effort lifts.',
        },
        {
          id: 'b6_carry', name: 'Unilateral Suitcase Carry + McGill Curl-Up', short: 'Suitcase carry + curl-up',
          dose: '3 × 30–40 s/side + 2 × 6–8', target: 'Core / trunk', sets: 3, reps: [30, 40], repLabel: 'Seconds / side',
          extra: { label: 'McGill curl-up (reps)', sets: 2, reps: [6, 8] },
          loads: ['20 lb', '20 lb', '20 lb'], rir: '3',
          how: [
            'Suitcase carry: hold a single dumbbell (15–20 lb) in one hand like a suitcase and walk tall at a steady pace without leaning to the side or hiking your hip/shoulder.',
            'McGill curl-up: lie on your back with one knee bent and one leg straight, hands lightly supporting the natural curve of your lower back. Brace and lift your head and shoulders just a few inches together, holding briefly per rep.',
          ],
          focus: 'Builds trunk stiffness and anti-side-bending control to protect your lower back during daily walks and toddler carries. Avoid neck tugging or rounding the lower spine.',
        },
      ],
    },
  },
};

// Built automatically (don't edit): a lookup table from exercise id to that
// exercise's definition, e.g. PROGRAM.byId['a1_rdl'] -> the RDL object. app.js
// uses it to find an exercise's cues and labels from a saved session's `key`.
// It loops over both workouts and adds every exercise to the table.
PROGRAM.byId = {};
['A', 'B'].forEach(k => PROGRAM.workouts[k].exercises.forEach(ex => { PROGRAM.byId[ex.id] = ex; }));
