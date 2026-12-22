export interface MechanismVariant {
  id: string;
  label: string;
  description: string;
  pros: string[];
  cons: string[];
}

export interface MechanismExample {
  label: string;
  note: string;
}

export interface MechanismCategory {
  id: string;
  label: string;
  summary: string;
  /** Optional link to the Simulate page tool (`/simulate?tool=<tool>`) for sizing this mechanism. */
  simTool?: { tool: string; label: string };
  variants: MechanismVariant[];
  /** Questions worth answering at kickoff before committing to this mechanism. */
  designQuestions: string[];
  examples: MechanismExample[];
}

/**
 * General-purpose FRC mechanism reference — not tied to a specific year. A game's scoring
 * actions tag which of these are relevant (see ScoringAction.mechanismTags in games/types.ts).
 * Examples below name well-established FRC archetypes/teams, kept intentionally general —
 * treat as a starting point for film study, not a citation.
 */
export const MECHANISM_LIBRARY: MechanismCategory[] = [
  {
    id: "drivetrain",
    label: "Drivetrain",
    summary: "Usually the very first decision made at kickoff, often within hours — everything else (weight budget, wiring, defense strategy) builds on top of it. Not tied to a scoring action, so it's not tagged \"this year\" like the others, but it belongs at the top of your kickoff conversation.",
    simTool: { tool: "drivetrain", label: "Size it: Drivetrain / Swerve simulator" },
    variants: [
      {
        id: "west-coast-tank",
        label: "West Coast / tank drive",
        description: "Fixed wheels on both sides, skid-steer to turn. The long-running default across most of FRC.",
        pros: ["Simple, cheap, well-understood — tons of prior art and off-the-shelf kits", "Fewer moving parts than swerve, easier to maintain mid-event", "Lower weight and cost budget, leaves more for mechanisms"],
        cons: ["Can't strafe — every reposition is a turn, which costs cycle time in tight spaces", "Loses head-on pushing matches against a well-built swerve bot"],
      },
      {
        id: "swerve",
        label: "Swerve drive",
        description: "Each wheel module both drives and steers independently, so the robot can translate in any direction while facing any heading.",
        pros: ["Full translational freedom — big cycle-time win when the field rewards repositioning without re-aiming", "Lets a turret-less shooter or intake stay aimed while moving"],
        cons: ["Expensive and complex — four steerable modules, more motors/encoders/wiring, more that can fail", "Real programming investment (odometry, module offsets) before it's driveable well", "Needs real fabrication/CNC capability or a bought module kit — not a first-year team's rookie drivetrain"],
      },
      {
        id: "mecanum",
        label: "Mecanum",
        description: "Angled roller wheels let the robot strafe without turning, using a fixed (non-steering) drivetrain.",
        pros: ["Strafing capability without swerve's steering complexity", "Simpler control software than swerve"],
        cons: ["Significant traction/pushing-power loss vs. tank or swerve — rollers reduce grip", "Rarely seen at the competitive end of FRC for this reason"],
      },
      {
        id: "kit-drivebase",
        label: "Kit-of-Parts / vendor drivebase",
        description: "A pre-designed drivebase (e.g. the official 2026 KitBot, or a vendor kit like AndyMark's) built largely as documented rather than custom-designed.",
        pros: ["Removes drivetrain as a build-season risk entirely — proven, documented, fast to assemble", "Frees mentor/lead time to focus on the scoring mechanism instead"],
        cons: ["Less optimized for this year's specific field/game than a custom design", "Less of a learning opportunity for students who want the fabrication experience"],
      },
    ],
    designQuestions: [
      "Does this year's field reward strafing/omnidirectional movement, or is straight-line speed and pushing power what matters?",
      "Does the team have the fabrication capability (and the mentor bandwidth) to build and debug swerve well, or would that time be better spent elsewhere?",
      "How much of the weight and cost budget is the drivetrain allowed to take before it starves the scoring mechanism?",
      "Is this a rebuild of last year's drivetrain, or does the new game genuinely demand a different one?",
    ],
    examples: [
      {
        label: "254's long swerve program",
        note: "Team 254 has run swerve for years and is closely associated with Swerve Drive Specialties (a long-time sponsor) — a good reference point for what a mature, well-supported swerve program looks like, not a reason to assume swerve is right for every team.",
      },
      {
        label: "254's fast 2013 drivetrain lock",
        note: "In their kickoff-week blog, 254 documented picking a 32\"x24\" frame and 6-wheel drivetrain within the first few days via continuous mentor/student conversation rather than a long formal design review — speed of decision mattered as much as the decision itself.",
      },
    ],
  },
  {
    id: "intake",
    label: "Intakes",
    summary: "Whatever gets a game piece off the field and into the robot. Usually the single biggest lever on cycle time — a slow or unreliable intake caps everything downstream.",
    simTool: { tool: "slapdown", label: "Size it: Slapdown Intake simulator" },
    variants: [
      {
        id: "over-bumper-roller",
        label: "Over-the-bumper roller",
        description: "Compliant wheels/rollers mounted above bumper height, pull the piece up and over into the robot.",
        pros: ["Doesn't need a bumper cutout", "Simple geometry, easy to prototype fast", "Usually tolerant of piece position/rotation"],
        cons: ["Higher pickup point can be slower to align to a piece on the carpet", "Compliant wheels wear out over a season"],
      },
      {
        id: "under-bumper",
        label: "Under-the-bumper (ground) intake",
        description: "Intake rollers/belts sit low, close to the carpet, often behind a bumper cutout, so the robot can drive straight over a piece to collect it.",
        pros: ["Fastest pickup — often no fine alignment needed, just drive over it", "Piece is low and central, easy hand-off to an indexer"],
        cons: ["Needs a bumper cutout (rules/robustness tradeoff)", "More vulnerable to damage from defense/collisions"],
      },
      {
        id: "claw-clamp",
        label: "Claw / clamp",
        description: "A pincer or clamping end-effector that grips a piece directly, often on an arm.",
        pros: ["Very secure hold once gripped — good for pieces that need controlled placement, not just scoring by volume", "Works well for oddly-shaped or rigid pieces"],
        cons: ["Slower cycle — needs precise alignment to grip", "More failure points (grip sensors, pneumatics/motors for open-close)"],
      },
      {
        id: "vacuum",
        label: "Vacuum / suction",
        description: "Fans or pumps create suction to grab a piece on contact.",
        pros: ["Very fast, forgiving pickup — minimal alignment needed", "Can hold a piece against an odd surface"],
        cons: ["Power-hungry, adds weight (pumps/fans)", "Seal/reliability risk — a punctured or dirty piece can break the seal"],
      },
    ],
    designQuestions: [
      "How precisely does the drive team need to align to the piece — drive-over-it forgiving, or does it need a controlled approach?",
      "Does the piece need to be re-oriented on the way in, or does the indexer handle that?",
      "What's the realistic time from 'piece visible' to 'piece secured in robot' — that's your pickup-time input for the cycle calculator.",
      "How does this survive contact — bumping a defender, or a piece jamming halfway in?",
    ],
    examples: [
      { label: "Under-bumper roller intakes", note: "The dominant archetype for ground game pieces since the mid-2010s (cubes, cones, notes, coral) — teams like 254 and 1678 are consistently cited for making these both fast and robust." },
      { label: "Claw/clamp end-effectors", note: "Common wherever precise placement matters more than raw speed, e.g. 2023 Charged Up cone scoring." },
    ],
  },
  {
    id: "indexer",
    label: "Indexers",
    summary: "Moves and holds pieces inside the robot between intake and the scoring mechanism. Often invisible in game highlight reels but is where most jams and cycle-time losses actually happen.",
    simTool: { tool: "belts", label: "Size it: Belt and chain calculator" },
    variants: [
      {
        id: "belt-serializer",
        label: "Belt/roller serializer",
        description: "Belts or rollers carry pieces along a channel, usually single-filing multiple pieces toward the shooter/scorer.",
        pros: ["Handles multiple pieces in queue — good if the game rewards carrying capacity", "Straightforward to tune speed to match shooter feed rate"],
        cons: ["Jams are the #1 failure mode — needs sensors/vision or a manual unjam plan", "Adds length/weight to the robot"],
      },
      {
        id: "hopper-funnel",
        label: "Hopper / funnel",
        description: "A passive or lightly-agitated bin that funnels pieces down to a single feed point by gravity.",
        pros: ["Fewer moving parts than a belt system", "Naturally buffers pieces without active control"],
        cons: ["Can bridge/jam with certain piece shapes", "Less precise about feed timing"],
      },
      {
        id: "direct-feed",
        label: "Direct feed (no indexer)",
        description: "Intake feeds straight into the shooter/scoring mechanism — no intermediate storage.",
        pros: ["Simplest, lightest, fewest failure points", "Fastest single-piece cycle — no hand-off delay"],
        cons: ["Zero buffer — can't intake while scoring", "Bad fit if the game rewards holding multiple pieces at once"],
      },
    ],
    designQuestions: [
      "Does this year's game reward holding multiple pieces at once, or is one-at-a-time scoring competitive?",
      "What happens when a piece jams mid-match — can a driver clear it without a pit visit?",
      "Does the indexer need to track how many pieces it's holding (sensors) for driver feedback or auto-aim logic?",
    ],
    examples: [
      { label: "Belt serializers for high-capacity games", note: "Common in games with lots of small game pieces on the field at once (e.g. 2022 Rapid React cargo, 2024 Crescendo notes)." },
      { label: "Direct-feed, no indexer", note: "Common when the scoring cycle is already fast and simple — adding an indexer would just add mass and failure points." },
    ],
  },
  {
    id: "shooter",
    label: "Shooters / Launchers",
    summary: "Scores a piece from a distance instead of driving it to the goal directly. Trades mechanical complexity for cycle-time and positioning flexibility.",
    simTool: { tool: "trajectory", label: "Size it: Shooter trajectory simulator" },
    variants: [
      {
        id: "flywheel",
        label: "Flywheel (spinning wheel launcher)",
        description: "One or two spinning wheels fling the piece toward the goal at a fixed or variable angle/speed.",
        pros: ["Very fast cycle once spun up — no aiming mechanism needed beyond drivetrain heading", "Well-understood, lots of prior art to learn from"],
        cons: ["Accuracy depends on consistent piece compression/spin-up time", "Usually needs a hood/turret for variable distance, adding complexity"],
      },
      {
        id: "turret",
        label: "Turret-mounted shooter",
        description: "A flywheel or launcher on a rotating turret, often paired with vision tracking, so the drivetrain doesn't need to face the goal to score.",
        pros: ["Can shoot on the move — huge cycle-time win if the field layout rewards it", "Decouples aiming from driving, easier for the driver"],
        cons: ["Significant added complexity (rotation control, wiring through a rotating joint, vision)", "More that can go wrong under time pressure"],
      },
      {
        id: "catapult",
        label: "Catapult / flipper",
        description: "A spring, pneumatic, or motor-driven arm flings the piece in one motion rather than a continuous spin-up.",
        pros: ["Simple, robust, few tuning variables once dialed in", "Low continuous power draw"],
        cons: ["Slow cycle — usually one shot at a time with a reset/recharge delay", "Harder to vary distance/power on the fly"],
      },
    ],
    designQuestions: [
      "Does the game's point structure reward shooting from a distance, or is it just as good to drive up and place the piece?",
      "How much does accuracy degrade with distance, and is that a driver skill problem or a mechanical one?",
      "What's the realistic spin-up/reset time between shots — that's a direct input to the cycle calculator.",
    ],
    examples: [
      { label: "Two-wheel flywheels", note: "Became the standard high-goal shooter archetype in 2022 Rapid React — widely copied because of the speed/accuracy tradeoff being well understood." },
      { label: "Swerve + turret combo", note: "Teams like 254, 1678, and 2910 are frequently cited for pairing swerve drive with a vision-tracked turret to shoot while moving." },
      {
        label: "254's parallel shooter prototyping (2013 Ultimate Ascent)",
        note: "On kickoff day, 254 immediately started prototyping three completely different shooter concepts at once — a radius design, a linear design, and a thrower-arm design — instead of debating on paper. They picked a winner from hardware, not a whiteboard. Worth copying even if your team is much smaller: prototype your top 2 shooter ideas in parallel for a few days before committing CAD time to either.",
      },
    ],
  },
  {
    id: "climber",
    label: "Climbers",
    summary: "One-time endgame mechanism, not a repeated cycle — but often worth as many points as several fuel/game-piece cycles combined, so it's a real build-vs-buy tradeoff against more intake/scoring polish.",
    simTool: { tool: "climber", label: "Size it: Climber / Elevator Stages simulator" },
    variants: [
      {
        id: "telescoping-elevator",
        label: "Telescoping / elevator climber",
        description: "A vertical stage (often on the same elevator used for scoring) extends up to hook or reach a climbing structure.",
        pros: ["Can reuse the scoring elevator's motors/structure — less added weight", "Scales naturally to multi-level climbs"],
        cons: ["Tall stowed height can be a packaging/stability problem", "Elevator failure late in a match loses both scoring and climbing"],
      },
      {
        id: "winch-hook",
        label: "Winch + static hook",
        description: "A fixed hook engages a bar/rung, then a winch pulls the robot up.",
        pros: ["Mechanically simple and very reliable once the hook is engaged", "Independent of the scoring mechanism — one failure doesn't take out the other"],
        cons: ["Needs precise driver positioning to engage the hook", "Slow — winching up takes real time, budget it in endgame planning"],
      },
      {
        id: "pneumatic-piston",
        label: "Pneumatic piston climb",
        description: "Compressed air pistons extend to push/pull the robot up in one fast motion.",
        pros: ["Very fast once triggered", "Simple control (just a solenoid), low code complexity"],
        cons: ["Limited by air budget (compressor/tank size) — usually a one-shot mechanism", "Less controllable mid-climb than a motor-driven system"],
      },
      {
        id: "passive-park",
        label: "Passive park / no climb",
        description: "Skip climbing — just get to the required zone for a smaller guaranteed points.",
        pros: ["Zero added mechanism, weight, or failure risk", "Guaranteed points if the zone is easy to reach"],
        cons: ["Leaves significant points on the table if climbing pays much more (check this year's point table)", "Can lose a tiebreaker/ranking point that requires actual climb points"],
      },
    ],
    designQuestions: [
      "How many points is the highest climb level worth vs. how many extra scoring cycles that time/weight budget could buy instead?",
      "How long does a full climb actually take in practice, including alignment — does it fit the endgame window with margin for a bad approach?",
      "What happens if the climb fails halfway — does the robot fall, foul, or just fail to score (no penalty)?",
      "Does this need to work with a partner robot also climbing at the same time/structure?",
    ],
    examples: [
      { label: "Telescoping elevator reuse", note: "Common when a game's scoring mechanism is already an elevator (e.g. 2023 Charged Up, 2025 Reefscape) — climbing becomes almost free." },
      { label: "Winch + hook endgame", note: "A long-running FRC archetype (2018 Power Up climb, 2020/2025 style bar climbs) valued for reliability over speed." },
    ],
  },
  {
    id: "elevator",
    label: "Elevators",
    summary: "Gives you height without changing reach: a carriage rides up a set of nested stages. How you rig it decides how fast it moves and how much load the motor sees. Elevators are also a common base for a climber (see Climbers).",
    simTool: { tool: "linear", label: "Size it: Linear simulator" },
    variants: [
      {
        id: "elevator-cascade",
        label: "Cascade rigging",
        description: "Every stage moves at the same time, and each stage has its own cable or belt run up and down.",
        pros: ["Fast, since all stages travel together", "Each stage is easy to understand and fix", "The most common choice for 2-3 stage elevators"],
        cons: ["The motor sees the load multiplied by the number of stages", "More belts or cables to route and keep tight"],
      },
      {
        id: "elevator-continuous",
        label: "Continuous rigging",
        description: "One cable or belt runs through all the stages. The carriage rises first, then the stages follow.",
        pros: ["One run to tension", "Less load on the motor than cascade for the same travel", "Carriage moves before the stages do, which helps if you only need low heights some of the time"],
        cons: ["Long, tricky routing", "Slower top speed than cascade", "Hard to re-rig in the pit"],
      },
      {
        id: "elevator-drive-medium",
        label: "Cable vs. chain vs. belt (drive medium)",
        description: "A separate choice from the rigging: what actually pulls the stages. Cable is light and quiet, chain is strong and easy to source, belt is light and clean when it runs inside the tube.",
        pros: ["Belt inside the tube is protected and compact, and vendor elevator kits are built around it", "Chain is tough and forgiving of rough assembly", "Cable is light and can route around corners with pulleys"],
        cons: ["Belt service can mean taking the stage apart", "Chain is heavier and needs lubrication and tensioning", "Cable can stretch, fray or jump a pulley, and needs careful termination"],
      },
      {
        id: "elevator-single-stage",
        label: "Single stage",
        description: "One carriage riding fixed rails, with no nested stages.",
        pros: ["Simplest, lightest and easiest to program", "Fewest things to jam or tension"],
        cons: ["Height is limited to roughly the frame height", "Not enough if the goal is well above the robot"],
      },
      {
        id: "elevator-leadscrew",
        label: "Leadscrew / ratcheting hold",
        description: "A leadscrew (or a ratchet or brake on a normal drive) holds the elevator in place without the motor working against gravity.",
        pros: ["Holds position with no power, which is useful for a climber or a heavy load", "Can be very compact"],
        cons: ["Usually slower than a belt or cable elevator", "A leadscrew can bind if the frame flexes or twists", "A ratchet adds a mechanism that can fail to engage or release"],
      },
    ],
    designQuestions: [
      "What is the lowest and highest height the game piece needs to reach, and how much of that can the robot's own frame cover?",
      "How many stages do we need to reach the top height while still fitting in the starting height limit?",
      "Do we need speed (cascade) or lower motor load (continuous)? How long can a trip from bottom to top take before it hurts the cycle time?",
      "How will gravity be handled: constant-force spring, feedforward in code, or a brake?",
      "What does the elevator do if it gets hit or jammed at the top, and can the pit crew fix a stage quickly?",
      "Will the same elevator also be the climber, and if so what loads does the climb add?",
      "How do we zero it at power-up: a hard stop at the bottom, a limit switch, or an absolute sensor?",
    ],
    examples: [
      {
        label: "WCP belt-in-tube blocks as our standard",
        note: "Our own reference (the 5090 Mechanism Reference) lists our standard as WCP Elevator Belt in Tube blocks, with the belt running inside the tube, 1/16\" wall tube stages and 5 mm HTD belts, plus a hard stop at the bottom to zero it and a constant-force spring or kG feedforward for gravity. Check the reference for the current details before ordering.",
      },
      {
        label: "Cascade is the usual pick for speed",
        note: "Our reference suggests cascade for speed with 2-3 stages, continuous for heavy loads or when the carriage must move before the stages extend, and single stage when the target is within about one stage of travel.",
      },
    ],
  },
  {
    id: "arm",
    label: "Arms / Pivots",
    summary: "A joint that swings a mechanism through an angle. Every joint you add is another thing to control, so fewer, stiffer, lower-backlash joints usually win. Height and reach are coupled on an arm, unlike an elevator.",
    simTool: { tool: "arm", label: "Size it: 4-Bar / Arm simulator" },
    variants: [
      {
        id: "arm-fixed-pivot",
        label: "Fixed pivot arm",
        description: "One joint swings the whole mechanism. Often a reduction and a belt or chain as the last stage, with the sprocket or pulley bolted to the arm.",
        pros: ["Simple and fast with only one degree of freedom", "Easy to model and program"],
        cons: ["Height and reach are coupled", "A long arm means a lot of torque at the pivot"],
      },
      {
        id: "arm-four-bar",
        label: "4-bar linkage",
        description: "Two parallel links keep the end of the mechanism at a constant angle as it swings.",
        pros: ["The end stays level (or at a fixed angle) without a wrist motor", "Good for reaching out and over something while carrying a piece"],
        cons: ["More pivots and parts to build and keep stiff", "Takes up more room than a single arm"],
      },
      {
        id: "arm-telescoping",
        label: "Telescoping pivot arm (\"pink arm\" style)",
        description: "A pivot plus an extension that slides along the arm, so you control angle and reach separately.",
        pros: ["Reach at any angle", "Can tuck small when retracted"],
        cons: ["More complex to build, with wiring that has to run along the extension", "Weight at the tip makes the pivot load worse", "Two things to control and tune"],
      },
      {
        id: "arm-counterbalance",
        label: "Counterbalance / gas spring assist",
        description: "A spring, gas spring or counterweight offsets some of the arm's weight so the motor does not fight gravity the whole time.",
        pros: ["Lower motor load and lower current draw when holding", "Can let you use a smaller motor or reduction"],
        cons: ["Only balances well at certain angles, so it needs tuning", "Adds parts and a mounting point, and a failed spring can drop the arm"],
      },
      {
        id: "arm-double-jointed",
        label: "Double-jointed arm",
        description: "Two pivots in series, a shoulder and an elbow.",
        pros: ["Very large reach, can score almost anywhere"],
        cons: ["Hard to control and hard on programmers", "Heavy far from the robot", "Only worth it if the team is confident in the controls"],
      },
    ],
    designQuestions: [
      "How far does the arm have to reach, and how heavy is everything at the end of it? That sets the torque at the pivot.",
      "Does the piece have to stay at a set angle (4-bar, wrist) while the arm moves?",
      "Where does the absolute encoder go, on the arm itself or after the gearbox? Can it survive a hit and never slip?",
      "How does the arm zero at power-up, with a hard stop or the absolute encoder?",
      "Does the arm hold position with the motor in brake mode, a mechanical brake, or a counterbalance? What happens when the robot is disabled?",
      "How much backlash can the scoring accuracy tolerate?",
      "Does the arm fit inside the frame perimeter and height limit when stowed?",
    ],
    examples: [
      {
        label: "Arm drive pattern from our reference",
        note: "Our 5090 Mechanism Reference lists MAXPlanetary plus a belt as the last stage, a pulley or sprocket bolted directly to the arm, and an absolute encoder on the pivot with a hard stop to zero. Its advice on the double-jointed arm is to use it only when we're very confident.",
      },
      {
        label: "Elevator plus wrist as an alternative",
        note: "When a game has multiple scoring heights, our reference points to an elevator with a small wrist on top, because height and angle become independent and easier to control. See Elevators and Wrists / End Effectors.",
      },
    ],
  },
  {
    id: "end-effector",
    label: "Wrists / End Effectors",
    summary: "The last piece of the chain: whatever actually holds or releases the game piece at the end of an arm or elevator, and the wrist that angles it. It rides on the end of the mechanism, so weight here costs you more than weight anywhere else.",
    simTool: { tool: "arm", label: "Size it: 4-Bar / Arm simulator (wrist as a small pivot)" },
    variants: [
      {
        id: "ee-roller-claw",
        label: "Roller claw",
        description: "One or two sets of wheels or rollers that pull a piece in and spit it out, with no open and close.",
        pros: ["Forgiving about how the piece lines up", "Simple, one motor, often no pneumatics"],
        cons: ["The piece can slip or be knocked out without a hold-in-place roller current or a sensor", "Less precise placement than a clamp"],
      },
      {
        id: "ee-pinch-clamp",
        label: "Pinch / clamp",
        description: "Two jaws close on the piece, driven by a motor or a piston.",
        pros: ["Very secure hold once gripped", "Good for rigid or oddly shaped pieces"],
        cons: ["Needs more precise alignment to grab", "More moving parts and a grip sensor or limit"],
      },
      {
        id: "ee-active-wrist",
        label: "Active wrist",
        description: "A motor-driven pivot at the end of the arm or elevator that angles the end effector.",
        pros: ["Lets one mechanism score at several angles", "Pairs well with an elevator, because height and angle are independent"],
        cons: ["Another degree of freedom to control", "Wrist mass rides on the carriage and adds load to everything below it"],
      },
      {
        id: "ee-passive-wrist",
        label: "Passive wrist",
        description: "A free or spring-loaded joint that lets the end effector self-level or flex under load instead of being motor-driven.",
        pros: ["No motor or control, so lighter and simpler", "Can absorb contact with a wall or goal"],
        cons: ["Angle is not precisely controlled", "Can flop around when the robot moves or is hit"],
      },
      {
        id: "ee-vacuum",
        label: "Vacuum end effector",
        description: "A pump and suction cup (or similar) holds a piece by suction, instead of squeezing it.",
        pros: ["Forgiving pickup, needs less alignment", "Can hold a piece with a flat face against an odd surface"],
        cons: ["Pump adds weight and power draw", "Depends on a good seal, and a dirty or damaged piece can break it"],
      },
    ],
    designQuestions: [
      "What shape and size is the piece, and is it better to squeeze it, roll it, or suck it?",
      "How accurately do we need to line up with the piece or the goal? That decides how forgiving the end effector has to be.",
      "How do we know we have the piece: a current spike, a limit switch, or a break-beam sensor?",
      "Does the scoring angle change between targets? If so, do we need an active wrist or a different mechanism?",
      "How much weight can we put at the end before it hurts the arm or elevator?",
      "Can the piece be intaked straight into the end effector, or does a handoff to it (see Handoff / Storage) make more sense?",
    ],
    examples: [
      {
        label: "Claw / clamp grips",
        note: "These show up when precise placement matters more than raw speed. The Intakes category covers claws on the intake side, which is the same idea.",
      },
      {
        label: "Wrist on top of an elevator",
        note: "Our 5090 Mechanism Reference calls elevator plus wrist the usual modern answer for multiple scoring heights, with the drawback that the wrist mass rides on the carriage.",
      },
    ],
  },
  {
    id: "turret",
    label: "Turrets",
    summary: "A rotating base that lets a shooter or mechanism aim without the whole robot turning. Compare with the \"Turret-mounted shooter\" variant in the Shooters / Launchers category, which is the same idea seen from the shooter side. The alternative is a fixed shooter aimed by driving the robot.",
    simTool: { tool: "arm", label: "Size the pivot motor (arm tool, treat the turret as a rotating joint)" },
    variants: [
      {
        id: "turret-ring-bearing",
        label: "Ring / lazy-susan bearing turret",
        description: "A large bearing ring supports the rotating plate, and a motor turns it with a gear or belt.",
        pros: ["Rigid and well supported, so it holds aim under shooter forces", "Keeps the center open for wiring and game piece path"],
        cons: ["Large bearing and a larger base cost weight and space", "Needs a flat, stiff mounting surface"],
      },
      {
        id: "turret-gear-driven",
        label: "Gear-driven turret",
        description: "A pinion on the motor meshes with a large gear (or gear segment) on the turret.",
        pros: ["Positive drive, no slipping", "Large reduction in a small space"],
        cons: ["Backlash hurts aim unless it is tuned out", "Heavier and needs precise center distances"],
      },
      {
        id: "turret-belt-driven",
        label: "Belt-driven turret",
        description: "A belt wraps the turret base and is driven by a small pulley on the motor side.",
        pros: ["Quiet and light", "Low backlash when tensioned well"],
        cons: ["Needs tension and a good belt path", "A belt can skip if it is overloaded or hit"],
      },
      {
        id: "turret-limited-vs-continuous",
        label: "Limited vs. continuous rotation",
        description: "Limited rotation (roughly less than a full turn) uses a cable wrap or flexible harness. Continuous rotation needs a slip ring or equivalent to pass power and signal through.",
        pros: ["Limited rotation is simple, with cable slack and software limits", "Continuous rotation means the turret never has to unwind"],
        cons: ["Limited rotation needs software that unwinds the turret before the cables bind", "Continuous rotation needs a slip ring, which is another part that can fail"],
      },
      {
        id: "turret-aim-by-driving",
        label: "No turret: aim by driving",
        description: "A fixed shooter, and the drivetrain rotates the whole robot to aim.",
        pros: ["No extra mechanism, weight, or wiring through a rotating joint", "Fewer things to fail"],
        cons: ["The robot has to stop or turn to aim, which costs cycle time", "Harder to shoot while moving"],
      },
    ],
    designQuestions: [
      "How much time would we save by aiming while driving, compared to stopping to aim? Is that worth the extra mechanism?",
      "How far does the turret need to rotate: a small arc, 180 degrees, or all the way around?",
      "How will wiring and any pneumatics get through the rotating joint?",
      "What is the heaviest mass we are putting on the turret, and how fast does it need to turn?",
      "How do we know where the turret is pointing: an absolute encoder, and what zeroes it?",
      "Will vision tracking give us the aim target, and does the programming team have time to build it?",
      "What happens at the end of the cable wrap: a hard stop, or software limits only?",
    ],
    examples: [
      {
        label: "Turret on our dev bot",
        note: "Our 5090 Mechanism Reference notes our dev bot has a turret, so the programmers already know how to control one. Check the reference for current details.",
      },
      {
        label: "Shooter-side view",
        note: "The Shooters / Launchers category includes a turret-mounted shooter variant with its own pros and cons. Read both together.",
      },
    ],
  },
  {
    id: "handoff-storage",
    label: "Handoff / Storage",
    summary: "Everything that moves and holds game pieces between pickup and scoring: hoppers, conveyors, in-robot staging, and the handoff from one mechanism to the next. Related to Intakes and Indexers, but this is where jams and timing problems between mechanisms tend to show up.",
    simTool: { tool: "belts", label: "Size it: Belt and chain simulator" },
    variants: [
      {
        id: "handoff-hopper",
        label: "Hopper / funnel",
        description: "A shaped bin that collects pieces and lets gravity (or agitation) feed them toward the next stage.",
        pros: ["Simple, with few or no moving parts", "Holds a lot of pieces"],
        cons: ["Pieces can jam or bridge across the opening", "Piece order and count are not controlled"],
      },
      {
        id: "handoff-belt-channel",
        label: "Belt / conveyor channel",
        description: "A set of belts or rollers that pushes pieces in a controlled line through the robot.",
        pros: ["Controlled order and spacing", "Easy to add sensors along the path"],
        cons: ["More parts to build and align", "A single jam can block the whole channel"],
      },
      {
        id: "handoff-indexer-to-shooter",
        label: "Indexer-to-shooter handoff",
        description: "The last roller or belt that feeds a piece into the shooter wheels at the right time.",
        pros: ["Keeps the shot timing consistent", "A gate or feeder wheel lets you hold a piece until the shooter is up to speed"],
        cons: ["Timing between feeder and shooter matters and needs tuning", "Too much feed speed or compression changes shot accuracy"],
      },
      {
        id: "handoff-intake-to-scorer",
        label: "Intake-to-scoring-mechanism handoff",
        description: "The piece moves from the intake to an arm, elevator, or end effector, often with a stop in between.",
        pros: ["Lets each mechanism be simple and specialized", "The intake can keep working while the scorer moves"],
        cons: ["Each handoff is a place to jam or drop a piece", "Alignment between mechanisms has to be right every cycle"],
      },
      {
        id: "handoff-staging",
        label: "In-robot storage / staging",
        description: "Holding one or more pieces inside the robot, in a known position, until the scorer is ready.",
        pros: ["Lets the robot pick up the next piece while moving to the goal", "Cuts cycle time when pickup and scoring are far apart"],
        cons: ["Takes room and weight", "Count limits in the rules can cap how much storage is useful (check the manual)"],
      },
      {
        id: "handoff-sensors",
        label: "Piece-detection sensors",
        description: "Break-beam, limit switch, or current-based detection that tells the code where a piece is.",
        pros: ["Lets the code stop, hold, and hand off without the driver guessing", "Often cheap and light"],
        cons: ["Dirt, lighting, or the piece's color and shape can fool some sensors", "Wiring and mounting to survive contact adds work"],
      },
    ],
    designQuestions: [
      "How many pieces do we need to carry at once, and what does the game manual allow?",
      "Does the order or orientation of the pieces matter when they reach the scorer?",
      "Where is the most likely jam point, and how can a driver clear it?",
      "How do we know where a piece is: sensors, current spikes, or timing?",
      "Can the intake feed the scorer directly, or does a stop in the middle make more sense?",
      "What happens to a piece if the robot is hit or disabled mid-handoff?",
    ],
    examples: [
      {
        label: "Spindexer / rotating hopper",
        note: "Our 5090 Mechanism Reference lists a spindexer (rotating hopper) as one of the indexer options. See the Indexers category for the related belt serializer, hopper, and direct-feed variants.",
      },
    ],
  },
];

export function getMechanismCategory(id: string): MechanismCategory | undefined {
  return MECHANISM_LIBRARY.find((m) => m.id === id);
}
