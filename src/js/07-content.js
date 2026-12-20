/* 07-content.js — CS.content: tips, verdicts, offline CFO pool, boss lore, glossary and how-to copy (SPEC 9.7, 10). */
(function () {
  'use strict';
  const CS = window.CS = window.CS || {};

  /* ---------------- tips (rotate per item) ---------------- */
  const TIPS = {
    ri_spiky: ['Commit to the floor you always run, never to the peak.', 'Spiky load? Cover peaks On-Demand; commit only the baseline.'],
    spot_db: ['Spot can vanish with 2 minutes notice. Not for your primary DB.', 'Spot is for restartable work: CI, batch, rendering.'],
    cache_dynamic: ['Caches match from the start: put changing text after the fixed part.', 'A cache that is never read only costs you the write.'],
    savings_plan: [
      'Compute Savings Plans cut up to 66% vs on-demand, any instance family.',
      'Commit to your steady baseline in $/hour; leave the spikes on-demand.',
      'Compute Savings Plans follow usage across regions and families. RIs don\'t.',
    ],
    rightsizing: [
      'A 10% CPU average is a resize request, not a success story.',
      'Check memory, not just CPU, before you shrink the instance.',
      'Rightsize first, then commit. Never reserve an oversized box.',
    ],
    zombie_cleanup: [
      'Unattached EBS volumes bill every hour of every month. Delete them.',
      'Idle load balancers, old Elastic IPs, orphan snapshots: all still billing.',
      'A zombie resource is spend with no owner. Ownerless means deletable.',
    ],
    tag_fix: [
      'Untagged spend can\'t be allocated, so it can\'t be defended either.',
      'Tag by team, env, and service, and enforce it with policy, not a wiki.',
      'Cost allocation tags must be activated in Billing before they appear.',
    ],
    reserved_instance: [
      'RIs lock a family and region for 1 or 3 years. Choose well.',
      'Convertible RIs trade discount for flexibility. Standard RIs don\'t bend.',
      'Buy RIs for the floor of your usage, never for the peak.',
    ],
    untagged: [
      'Every untagged resource is a cost nobody admits to in the review.',
      'Tag coverage below 80% means your showback report is fiction.',
      'Untagged today, unexplained next quarter.',
    ],
    dev_env: [
      'Dev environments don\'t sleep unless you schedule them to.',
      'Auto-stop non-prod nights and weekends: about 70% of the hours are idle.',
      'Every dev stack needs an expiry date, not just an owner.',
    ],
    data_transfer: [
      'Cross-AZ traffic bills both ways. Keep chatty services in one AZ.',
      'Egress to the internet is the most expensive byte you own.',
      'Put a CDN in front of anything that repeats.',
    ],
    gpu_cluster: [
      'One 8-GPU instance can cost more per day than an engineer.',
      'GPU jobs need a budget alert and a hard stop, in that order.',
      'Spot or scheduled, never idle: GPUs are spend with a heartbeat.',
    ],
    vpc_endpoint: [
      'NAT Gateways charge per GB processed. Gateway endpoints to S3 are free.',
      'Route S3 and DynamoDB through gateway endpoints, not the NAT.',
    ],
    lifecycle_policy: [
      'Snapshots are incremental, but a thousand of them is still a bill.',
      'Data Lifecycle Manager can expire snapshots while you sleep.',
    ],
    snapshot: [
      'Nobody deletes snapshots. Automation has to.',
    ],
    spot_instance: [
      'Spot capacity is up to 90% off. Use it for work that can be interrupted.',
      'Batch jobs, CI builds and rendering are perfect Spot workloads.',
      'Mix Spot with On-Demand so a reclaim never takes your app down.',
    ],
    aws_credits: [
      'Credits are real money with an expiry date. Spend them that way.',
    ],
    response_cache: ['Same question twice? Serve the cached answer: zero tokens.'],
    output_cap: ['Output tokens cost 5x input. Ask for short answers.', 'Set max_tokens: rambling is billed per token.'],
    idle_endpoint: ['An endpoint with no traffic still bills every hour.'],
    graviton: [
      'Graviton: same app, Arm engine, up to 40% better price performance.',
      'Most Java, Python and Node apps run on Graviton unchanged.',
    ],
    gp3_upgrade: [
      'gp2 to gp3: 20% cheaper per GB, no downtime.',
      'gp3 includes 3,000 IOPS free. Stop paying for performance.',
    ],
    s3_tiering: [
      'Intelligent-Tiering: idle 30 days saves 40%, 90 days 68%.',
      'Cold data tiers down by itself. No retrieval fees; small monitoring fee.',
    ],
    prompt_caching: [
      'Cache the long prompt you resend: cached reads cost 10% or less.',
      'Put stable instructions first and the changing question last.',
      'Chatbots resend history every turn. Caching it is the easy win.',
    ],
    batch_api: [
      'Not urgent? Batch it: AI batch jobs cost 50% less.',
      'Nightly reports, evals and bulk tagging belong in the Batch API.',
      'Batch results arrive within 24 hours at half the price.',
    ],
    model_routing: [
      'Easy task, small model. Save the big model for hard reasoning.',
      'Classify, extract and summarize with a fast, cheap model.',
      'Route by difficulty: most requests never need the largest model.',
    ],
    context_bloat: [
      'Resending a huge context on every call multiplies the input bill.',
      'Retrieve only the relevant chunks instead of the whole document.',
      'Summarize old chat turns instead of resending all of them.',
    ],
    runaway_agent: [
      'Cap max_tokens and agent steps so one loop cannot burn the budget.',
      'Set a spend limit on every API key before you ship.',
      'Log token usage per feature so a runaway loop shows up fast.',
    ],
    // Boss trail charge (June). Not in SPEC 10; written for the NAT / VPC endpoint lesson.
    data_charge: [
      'A NAT Gateway bills per GB processed, so every small charge adds up.',
      'A VPC endpoint keeps S3 traffic off the NAT. Route it there instead.',
      'Find the chattiest service behind the NAT before the bill finds you.',
    ],
  };
  const GENERIC_TIPS = ['Every resource has a price.'];   // only for an id with no tips
  const tipCursor = Object.create(null);

  function tip(itemId) {
    const key = String(itemId);
    const list = Object.prototype.hasOwnProperty.call(TIPS, key) ? TIPS[key] : GENERIC_TIPS;
    const n = tipCursor[key] || 0;
    tipCursor[key] = n + 1;
    return list[n % list.length];
  }

  /* ---------------- lessons: one per item, read on a lesson card the first time you meet it ---------------- */
  // lever = the FinOps Foundation framing: Rate (pay less per unit), Usage (use less), Visibility (know who spends).
  // inGame = how the item's mechanic mirrors the real thing (intrinsic integration: the rule IS the lesson).
  // short = the one-sentence lesson (max 90 chars) shown after the player has felt the effect; how = the Field Guide text.
  // Figures are AWS / vendor published maxima or simple arithmetic; see README "Sources".
  const LESSONS = {
    savings_plan: { topic: 'cloud', lever: 'Rate', headline: 'Commit to the hour, not the hardware',
      short: 'Commit to a steady $/hour of compute and every covered hour costs less.',
      how: 'Promise AWS a steady $/hour of compute for 1 or 3 years and every matching hour gets cheaper. A Compute Savings Plan applies to any instance family and region, even Fargate and Lambda.',
      fact: 'Savings Plans can cut compute bills by up to 72% versus On-Demand prices.',
      inGame: 'A Savings Plan lowers your Spend Forecast and pushes the Budget Ceiling back up.' },
    reserved_instance: { topic: 'cloud', lever: 'Rate', headline: 'Marry your baseline, date your peaks',
      short: 'Reserve only the capacity you run 24/7; the discount locks you in for 1 or 3 years.',
      how: 'Reserve only the capacity you run 24/7. The discount is deep, but the vows last 1 or 3 years, so commit to the floor of your usage, never the peak.',
      fact: 'EC2 Reserved Instances save up to 72% versus On-Demand. Database Savings Plans now cover RDS too, but top out at 35%, so steady databases are often still reserved.',
      inGame: 'Grabbing one commits you: the snake cannot turn for 1.5 seconds. That is lock-in.' },
    rightsizing: { topic: 'cloud', lever: 'Usage', headline: 'Stop paying for empty seats',
      short: 'Shrink servers that idle at low CPU to the size the workload actually uses.',
      how: 'A server idling at 10% CPU is a bus carrying three passengers. Shrink it to fit; AWS Compute Optimizer recommends the right size from real usage.',
      fact: 'Within an EC2 instance family, each size down (say xlarge to large) roughly halves the hourly price.',
      inGame: 'Big Savings, and the forecast drops 5 points.' },
    spot_instance: { topic: 'cloud', lever: 'Rate', headline: 'Fly standby',
      short: 'Spot is spare capacity up to 90% off, for work that can restart if reclaimed.',
      how: 'Spot sells AWS spare capacity at a deep discount. You can be bumped with a 2-minute warning, so use it for work that can restart: batch jobs, CI builds, rendering, model training.',
      fact: 'Spot Instances can be up to 90% cheaper than On-Demand.',
      inGame: 'Spot items vanish fast, just as real Spot capacity can be reclaimed. Grab them while they last.' },
    graviton: { topic: 'cloud', lever: 'Rate', headline: 'Swap the engine, keep the car',
      short: 'Graviton (Arm) instances run most apps unchanged at better price performance.',
      how: 'Move workloads to AWS Graviton (Arm) instances. Most Java, Python, Node.js and container apps run as-is; native x86 code needs a rebuild and a test.',
      fact: 'AWS says Graviton instances deliver up to 40% better price performance than comparable x86 instances.',
      inGame: 'A solid saving that adds an optimized EC2 segment to your bill.' },
    gp3_upgrade: { topic: 'cloud', lever: 'Rate', headline: 'Same disk, smaller bill',
      short: 'Switch EBS volumes from gp2 to gp3: 20% cheaper per GB, with no downtime.',
      how: 'Switch EBS volumes from gp2 to gp3. It is a live change with no downtime, and gp3 includes a baseline of performance you used to pay extra for.',
      fact: 'gp3 costs 20% less per GB than gp2 and includes 3,000 IOPS and 125 MB/s at no extra charge.',
      inGame: 'A quick, low-risk win: the kind FinOps teams do first.' },
    s3_tiering: { topic: 'cloud', lever: 'Usage', headline: 'Let cold data chill',
      short: 'S3 Intelligent-Tiering moves data nobody reads into cheaper tiers on its own.',
      how: 'Turn on S3 Intelligent-Tiering and objects nobody reads slide into cheaper tiers on their own, then hop back when someone needs them. No retrieval fees; a small per-object monitoring fee applies, and objects under 128 KB stay put.',
      fact: 'AWS cites 40% savings once an object sits untouched for 30 days and 68% after 90 days.',
      inGame: 'Storage savings: an optimized S3 segment.' },
    zombie_cleanup: { topic: 'cloud', lever: 'Usage', headline: 'Ghostbusting',
      short: 'Delete what bills with no owner: unattached volumes, idle load balancers, spare IPs.',
      how: 'Hunt the undead: unattached EBS volumes, idle load balancers, forgotten snapshots, unused IP addresses. No owner, no traffic, no mercy.',
      fact: 'Since February 2024 every public IPv4 address on AWS costs about $3.65 a month, used or not.',
      inGame: 'Deletes 3 WASTE segments: your bill literally gets shorter.' },
    tag_fix: { topic: 'cloud', lever: 'Visibility', headline: 'Name every dollar',
      short: 'Tag every resource with an owner, so someone defends the spend or switches it off.',
      how: 'Tag every resource with team, project and environment. Spend you can trace is spend someone will defend, or switch off.',
      fact: 'The FinOps Foundation calls this the Inform phase: visibility comes first, because teams cut what they can see.',
      inGame: 'Small saving, big habit.' },
    vpc_endpoint: { topic: 'cloud', lever: 'Usage', headline: 'Take the free tunnel',
      short: 'Send S3 and DynamoDB traffic through free gateway endpoints, not the per-GB NAT.',
      how: 'Route S3 and DynamoDB traffic through gateway VPC endpoints so it never pays the NAT Gateway per-GB toll.',
      fact: 'Gateway VPC endpoints for S3 and DynamoDB have no hourly or data-processing charge.',
      inGame: 'Five of these defeat the NAT Gateway Beast in June.' },
    lifecycle_policy: { topic: 'cloud', lever: 'Usage', headline: 'Spring cleaning on autopilot',
      short: 'Lifecycle rules expire old snapshots and tier aging data without anyone remembering.',
      how: 'Lifecycle rules expire old snapshots and slide aging data down to cheaper storage classes, without anyone having to remember.',
      fact: 'S3 Glacier Deep Archive stores data for about $1 per terabyte per month.',
      inGame: 'Wipes out nearby Snapshot Hydra heads in December.' },
    prompt_caching: { topic: 'ai', lever: 'Rate', headline: 'Do not pay twice for the same words',
      short: 'Put the repeated part of a prompt first and cache it; later reads cost a fraction.',
      how: 'Put the long, repeated part of your prompt (instructions, documents, examples) first and cache it. Later calls reread it at a fraction of the price.',
      fact: 'With Anthropic prompt caching, cached input reads cost 10% of the normal input price, and less on the newest models.',
      inGame: 'An AI saving: adds an optimized AI API segment.' },
    batch_api: { topic: 'ai', lever: 'Rate', headline: 'If it can wait, it can be cheaper',
      short: 'AI work that can wait runs at half price through a batch API.',
      how: 'Reports, evaluations and bulk labeling do not need instant answers. Send them as a batch and collect the results later.',
      fact: 'Anthropic and OpenAI batch APIs both charge 50% less, with results within 24 hours.',
      inGame: 'An AI saving: adds an optimized AI API segment.' },
    model_routing: { topic: 'ai', lever: 'Usage', headline: 'Do not hire a professor to sort the mail',
      short: 'Send easy tasks to a small, cheap model; save the big one for hard reasoning.',
      how: 'Send simple jobs (classify, extract, summarize) to a small, fast model and save the frontier model for hard reasoning.',
      fact: 'Small AI models can cost 5 to 80 times less per token than the largest ones from the same provider.',
      inGame: 'An AI saving: adds an optimized AI API segment.' },
    response_cache: { topic: 'ai', lever: 'Usage', headline: 'Answer it once',
      short: 'Cache answers to repeat questions and skip the model call entirely.',
      how: 'Users ask the same questions again and again. Cache whole answers (by exact or similar question) and skip the model call entirely.',
      fact: 'A cached answer costs zero tokens: a 30% hit rate on repeat questions cuts that part of the bill by 30%.',
      inGame: 'An AI saving: adds an optimized AI API segment.' },
    output_cap: { topic: 'ai', lever: 'Usage', headline: 'Short answers, short bills',
      short: 'Output tokens cost 5x input on Claude, so ask for short answers and set max_tokens.',
      how: 'Output tokens cost more than input. Ask for concise formats, set max_tokens, and stop asking the model to restate the question.',
      fact: 'On current Claude models, output tokens cost 5x input tokens: Opus 5.5 is $4 in vs $20 out per million.',
      inGame: 'An AI saving: adds an optimized AI API segment.' },
    idle_endpoint: { topic: 'ai', lever: 'Usage', headline: 'The empty restaurant',
      short: 'A provisioned endpoint bills every hour, traffic or not: scale to zero or delete it.',
      how: 'A dedicated inference endpoint bills every hour it is up, traffic or not. Use serverless or scale-to-zero for spiky workloads and delete endpoints after experiments.',
      fact: 'Provisioned model endpoints, such as SageMaker real-time endpoints, bill per instance-hour even with zero requests.',
      inGame: 'Two AI WASTE segments and +7 forecast.' },
    ri_spiky: { topic: 'cloud', lever: 'Rate', headline: 'A discount you cannot use is a cost',
      short: 'A commitment bills every hour, so commit to the steady baseline, never the peak.',
      how: 'Commitments pay off only on steady usage. Lock 3 years of capacity for a load that spikes and drops and you pay for the idle hours too. Commit to the baseline; cover peaks with On-Demand or Spot.',
      fact: 'A Reserved Instance or Savings Plan bills every hour of its term, used or not.',
      inGame: 'Looks like a Reserved Instance (dashed amber outline), but adds waste and raises the forecast 5 points.' },
    spot_db: { topic: 'cloud', lever: 'Rate', headline: 'Cheap until it vanishes',
      short: 'Spot can be reclaimed with 2 minutes notice, so keep production databases off it.',
      how: 'Spot is up to 90% off because AWS can take it back with a 2-minute warning. Perfect for restartable work; for a production database it means outages and recovery work that cost more than the discount.',
      fact: 'Spot Instances get a 2-minute interruption notice before AWS reclaims the capacity.',
      inGame: 'Looks like Spot Instances (dashed amber outline), but adds waste and raises the forecast 6 points.' },
    cache_dynamic: { topic: 'ai', lever: 'Rate', headline: 'A cache that never hits',
      short: 'Caches match from the start, so changing text at the top makes every call miss.',
      how: 'Prompt caching only pays when the start of the prompt repeats. Put a timestamp or user name at the top and every call misses the cache, while cache writes cost extra.',
      fact: 'With Anthropic prompt caching, a 5-minute cache write costs 1.25x the normal input price; you only save when later calls read it.',
      inGame: 'Looks like Prompt Caching (dashed amber outline), but adds waste and raises the forecast 4 points.' },
    untagged: { topic: 'cloud', lever: 'Visibility', headline: 'The mystery charge',
      short: 'Untagged resources have no owner, so nobody switches them off: enforce tags by policy.',
      how: 'Untagged resources have no owner, so nobody switches them off. Enforce tags with policy (tag policies, SCPs), not good intentions.',
      fact: "Flexera's State of the Cloud surveys estimate roughly 27-32% of cloud spend is wasted.",
      inGame: 'Adds a striped WASTE segment and raises the forecast 3 points.' },
    dev_env: { topic: 'cloud', lever: 'Usage', headline: 'The lights left on',
      short: 'Schedule dev and test off at night and on weekends to cut their runtime by about 70%.',
      how: 'Dev and test machines idle every night and weekend. Schedule them off; the Instance Scheduler on AWS solution does it for you.',
      fact: 'Office hours are about 50 of the 168 hours in a week, so scheduling dev off cuts its runtime by about 70%.',
      inGame: 'Two WASTE segments and +6 forecast.' },
    data_transfer: { topic: 'cloud', lever: 'Usage', headline: 'The exit fee',
      short: 'Data leaving AWS or crossing zones is billed per GB, so keep chatty services close.',
      how: 'Data leaving AWS, or hopping between Availability Zones, is billed per GB. Keep chatty services together and put CloudFront in front of repeat downloads.',
      fact: 'Data into AWS is free; data between Availability Zones costs about $0.01 per GB in each direction.',
      inGame: 'It drifts across the board, the way egress creeps into the bill.' },
    gpu_cluster: { topic: 'ai', lever: 'Usage', headline: 'The forgotten furnace',
      short: 'Idle GPU machines burn cash by the hour, so set budget alerts and auto-stop.',
      how: 'GPU machines left running burn cash by the hour. Set budget alerts, auto-stop idle notebooks, and train on Spot where you can.',
      fact: 'A single 8-GPU cloud instance can cost tens of dollars an hour: six figures a year if forgotten.',
      inGame: 'Watch for the warning ring: it is the biggest spike in the game (+15).' },
    context_bloat: { topic: 'ai', lever: 'Usage', headline: 'The novel in every message',
      short: 'Every resent token is billed again: send relevant chunks and summarize old turns.',
      how: 'Resending the full chat history or whole documents on every call multiplies input tokens. Retrieve only the relevant chunks and summarize old turns.',
      fact: 'A 100,000-token context sent 1,000 times is 100 million billed input tokens.',
      inGame: 'Two AI WASTE segments and +5 forecast.' },
    runaway_agent: { topic: 'ai', lever: 'Usage', headline: 'The loop that ate the budget',
      short: 'Cap agent steps, max_tokens and per-key spend so one stuck loop cannot drain the budget.',
      how: 'Cap max_tokens and agent steps, log tokens per feature, and set spend limits per key so one stuck loop cannot burn money all night.',
      fact: 'AI platforms let you set workspace spend limits. Set them before launch, not after the invoice.',
      inGame: 'It wanders the board: runaway loops do not stay put.' },
    snapshot: { topic: 'cloud', lever: 'Usage', headline: 'Digital hoarding',
      short: 'Snapshots bill until someone deletes them, so give every backup an expiry date.',
      how: 'Each snapshot looks cheap; ten thousand do not. Give every backup an expiry date.',
      fact: 'By default, deregistering an AMI does not delete its EBS snapshots. They keep billing until someone removes them.',
      inGame: 'Ignore one and it splits in two. Hoarding compounds.' },
    aws_credits: { topic: 'cloud', lever: 'Rate', headline: 'Free money (terms and conditions apply)',
      short: 'Treat cloud credits as real money: they expire, and the habits outlive them.',
      how: 'Startup programs hand out cloud credits. Treat them like real money anyway: credits expire, and habits formed on free money get expensive the day they run out.',
      fact: 'AWS Activate has offered eligible startups up to $100,000 in AWS credits.',
      inGame: 'Rare and short-lived: a golden drop worth a big bonus. Lucky you.' },
    data_charge: { topic: 'cloud', lever: 'Usage', headline: 'The toll booth',
      short: 'A NAT Gateway bills for every GB it processes, so find your chattiest service.',
      how: 'NAT Gateways charge for every GB they process. Find the chattiest service behind yours.',
      fact: 'NAT Gateways bill per hour and per GB processed, even for traffic to AWS services in the same region.',
      inGame: 'The NAT Gateway Beast leaves these behind.' },
  };
  // Lessons the Field Guide tracks (the NAT trail charge shares the VPC Endpoint lesson).
  const LESSON_IDS = Object.keys(LESSONS).filter(k => k !== 'data_charge');

  const ACTIONS = {
    savings_plan: 'Check Cost Explorer\'s Savings Plans recommendations and cover your steady compute.',
    reserved_instance: 'Reserve only your always-on baseline (databases, core services).',
    rightsizing: 'Open AWS Compute Optimizer and downsize anything idling under 20% CPU.',
    spot_instance: 'Move CI, batch and rendering jobs to Spot.',
    graviton: 'Pick one container service and test it on Graviton.',
    gp3_upgrade: 'Convert gp2 EBS volumes to gp3 (live, no downtime).',
    s3_tiering: 'Turn on S3 Intelligent-Tiering for buckets with unknown access patterns.',
    zombie_cleanup: 'Delete unattached volumes, idle load balancers and unused public IPs.',
    tag_fix: 'Enforce team / project / env tags with a tag policy.',
    vpc_endpoint: 'Add S3 and DynamoDB gateway endpoints to VPCs that use a NAT Gateway.',
    lifecycle_policy: 'Add lifecycle rules: expire old snapshots, tier cold data.',
    prompt_caching: 'Cache the stable prefix of your biggest AI prompts.',
    batch_api: 'Move non-urgent AI jobs (evals, reports, labeling) to a Batch API.',
    model_routing: 'Route simple AI tasks to a small model; measure quality before and after.',
    untagged: 'Find untagged resources in Cost Explorer and assign owners.',
    ri_spiky: 'Check commitment utilization in Cost Explorer before buying more.',
    spot_db: 'Keep stateful databases off Spot; move CI and batch jobs onto it.',
    cache_dynamic: 'Move changing text (dates, names) below the cached prompt prefix.',
    dev_env: 'Schedule dev and test environments off at night and on weekends.',
    data_transfer: 'Find your top data-transfer line items and add CloudFront or same-AZ placement.',
    gpu_cluster: 'Set a budget alert and auto-stop on every GPU instance and notebook.',
    context_bloat: 'Trim resent chat history: summarize old turns, retrieve only relevant chunks.',
    runaway_agent: 'Set spend limits per API key and cap agent steps and max_tokens.',
    snapshot: 'Set a retention period on every backup and snapshot policy.',
    response_cache: 'Add an answer cache in front of your FAQ and support bots.',
    output_cap: 'Set max_tokens and ask for concise output formats on every AI call.',
    idle_endpoint: 'List model endpoints with near-zero traffic; move them to serverless or delete.',
    aws_credits: 'Track credit burn-down so the day they expire is not a surprise.',
  };
  const todo = id => ACTIONS[id] || null;

  function lesson(itemId) {
    const l = LESSONS[itemId];
    const item = CS.CONFIG.items[itemId];
    if (!l || !item) return null;
    return { id: itemId, title: item.name, glyph: item.glyph, good: item.kind === 'green', topic: l.topic, lever: l.lever,
             headline: l.headline, lesson: l.short || l.how, short: l.short, how: l.how, fact: l.fact, inGame: l.inGame };
  }

  /* ---------------- "Did you know?" facts: how companies cut cloud and AI bills ---------------- */
  const FACTS = [
    'Dropbox moved most of its storage off the public cloud and reported about $75M in savings over two years (2018 IPO filing).',
    '37signals (Basecamp, HEY) left the cloud in 2023 and estimated about $7M in savings over five years.',
    "Surveys such as Flexera's State of the Cloud put wasted cloud spend at roughly 27-32% of the bill.",
    'AWS says its Graviton (Arm) processors give up to 40% better price-performance than comparable x86 instances.',
    'Turning non-production servers off outside office hours cuts their running time by about 70%.',
    'Routing simple AI requests to a smaller model is often the single biggest AI cost saving.',
    'The FinOps Foundation framework has three phases: Inform (see the spend), Optimize (cut it), Operate (keep it cut).',
    'Archive storage can cost around 95% less than hot storage for data you rarely read.',
    'Rightsize before you buy commitments, so you never lock in a discount on an oversized machine.',
    'Startup programs such as AWS Activate have offered eligible startups up to $100,000 in cloud credits.',
    'Switching EBS volumes from gp2 to gp3 saves 20% per GB and needs no downtime.',
    'S3 Intelligent-Tiering moves data nobody touches to cheaper tiers automatically: 40% off after 30 idle days.',
    'FinOps has two big levers: Rate (pay less per unit, like Savings Plans) and Usage (use less, like rightsizing).',
  ];
  const FACTS_AI = [
    'Prompt caching can cut the cost of re-sent AI context by 90% or more.',
    'AI batch APIs run at half price when results can wait up to 24 hours.',
    'On current Claude models, output tokens cost 5x input tokens, so concise answers are a direct saving.',
    'Routing simple AI requests to a smaller model is often the single biggest AI cost saving.',
    'A cached answer costs zero tokens: caching repeat questions is the cheapest AI call of all.',
    'Idle GPUs and provisioned endpoints bill by the hour whether or not anyone uses them.',
  ];
  let factCursor = 0;
  const fact = track => { const list = track === 'ai' ? FACTS_AI : FACTS; return list[factCursor++ % list.length]; };
  // Learning tracks: 'all' | 'cloud' | 'ai'. Filters what spawns, what the quiz asks and what the Field Guide lists.
  const topicOf = id => (LESSONS[id] ? LESSONS[id].topic : 'cloud');
  const inTrack = (id, track) => !track || track === 'all' || topicOf(id) === track;

  /* ---------------- quiz bank: retrieval practice on the invoice + the before/after knowledge check ---------------- */
  // answer = index of the correct option. why = one line shown after answering (right or wrong).
  const QUIZ = [
    { lesson: 'reserved_instance', q: 'Your database runs 24/7 at a steady load for the next 3 years. Cheapest way to pay?',
      options: ['Spot Instances', 'A Reserved Instance or Savings Plan', 'On-Demand, to stay flexible'], answer: 1,
      why: 'Steady, always-on load is exactly what commitments are for: up to 72% off.' },
    { lesson: 'spot_instance', q: 'A nightly batch job can restart if interrupted. Which pricing fits best?',
      options: ['Spot Instances', 'A 3-year Reserved Instance', 'Bigger On-Demand instances'], answer: 0,
      why: 'Interruptible work + Spot = up to 90% off.' },
    { lesson: 'spot_instance', q: 'Why would you NOT run your production database on Spot?',
      options: ['Spot is slower', 'Spot capacity can be reclaimed with a 2-minute warning', 'Spot costs more at night'], answer: 1,
      why: 'Spot can be taken back. Great for restartable work, risky for stateful databases.' },
    { lesson: 'rightsizing', q: 'A server averages 8% CPU all month. First move?',
      options: ['Buy a 3-year commitment for it', 'Rightsize it to a smaller instance', 'Add a second server for safety'], answer: 1,
      why: 'Rightsize first, then commit, so you never lock in a discount on an oversized box.' },
    { lesson: 'savings_plan', q: 'What do you commit to with a Compute Savings Plan?',
      options: ['A specific instance type in one region', 'A steady $/hour of compute spend', 'A number of servers'], answer: 1,
      why: 'A $/hour commitment that applies across instance families, regions, Fargate and Lambda.' },
    { lesson: 'dev_env', q: 'Dev servers run 24/7 but people only work ~50 hours a week. Easiest saving?',
      options: ['Schedule them off outside working hours', 'Move them to a bigger instance', 'Buy Reserved Instances for them'], answer: 0,
      why: 'Off nights and weekends = roughly 70% less runtime.' },
    { lesson: 'zombie_cleanup', q: 'Which of these still costs money while doing nothing?',
      options: ['A stopped instance\'s attached EBS volume', 'A deleted S3 bucket', 'A deleted Lambda function'], answer: 0,
      why: 'Storage bills even when the server is stopped. Hunt unattached and idle volumes.' },
    { lesson: 'tag_fix', q: 'Why do FinOps teams insist on cost-allocation tags?',
      options: ['Tags make instances faster', 'So every dollar has an owner who can act on it', 'AWS requires tags to start a server'], answer: 1,
      why: 'Visibility first: teams cut the spend they can see is theirs.' },
    { lesson: 'gp3_upgrade', q: 'Easy, no-downtime storage win for most EBS volumes?',
      options: ['Move gp2 volumes to gp3', 'Move everything to io2', 'Double the volume size'], answer: 0,
      why: 'gp3 is 20% cheaper per GB than gp2 and includes baseline performance free.' },
    { lesson: 's3_tiering', q: 'You store logs nobody reads after a month. What helps automatically?',
      options: ['S3 Intelligent-Tiering or lifecycle rules', 'Copy them to a second bucket', 'Compress them by hand weekly'], answer: 0,
      why: 'Cold data slides into cheaper tiers on its own: 40% off after 30 idle days, 68% after 90.' },
    { lesson: 'vpc_endpoint', q: 'Private servers pull lots of data from S3 through a NAT Gateway. Cheaper route?',
      options: ['A bigger NAT Gateway', 'An S3 gateway VPC endpoint', 'A second internet gateway'], answer: 1,
      why: 'Gateway endpoints for S3 and DynamoDB have no per-GB charge. The NAT does.' },
    { lesson: 'prompt_caching', q: 'Your chatbot sends the same 5,000-token instructions on every call. Best fix?',
      options: ['Prompt caching', 'Use a bigger model', 'Raise max_tokens'], answer: 0,
      why: 'Cached input is read at 10% of the normal input price or less.' },
    { lesson: 'batch_api', q: 'You need to label 200,000 support tickets by tomorrow morning. Cheapest way?',
      options: ['Real-time API calls, as fast as possible', 'A Batch API job', 'The largest model, to be safe'], answer: 1,
      why: 'Batch APIs charge 50% less when results can wait up to 24 hours.' },
    { lesson: 'model_routing', q: 'Classifying emails as spam or not spam. Which model?',
      options: ['The largest frontier model', 'A small, fast model', 'Two large models that vote'], answer: 1,
      why: 'Simple tasks rarely need the biggest model, and small ones can cost 5-80x less per token.' },
    { lesson: 'context_bloat', q: 'Each AI call resends the whole 80-message chat history. What should you do?',
      options: ['Summarize old turns and send only what is relevant', 'Send it twice to be sure', 'Switch to a larger context window'], answer: 0,
      why: 'Input tokens are billed on every call. Less resent context, smaller bill.' },
    { lesson: 'runaway_agent', q: 'An AI agent got stuck retrying all night. Which guardrail would have capped the damage?',
      options: ['A spend limit plus max steps and max_tokens', 'A faster model', 'More detailed logging only'], answer: 0,
      why: 'Limits stop a loop. Logs only tell you about it afterwards.' },
    { lesson: 'response_cache', q: 'A help-desk bot gets the same 50 questions all day. Cheapest improvement?',
      options: ['Cache answers to repeat questions', 'Switch to a bigger model', 'Lower the temperature'], answer: 0,
      why: 'A cached answer costs zero tokens.' },
    { lesson: 'output_cap', q: 'Which tokens usually cost more on Claude models?',
      options: ['Input tokens', 'Output tokens', 'They cost the same'], answer: 1,
      why: 'Output is priced 5x input on current Claude models, so concise answers save the most.' },
    { lesson: 'idle_endpoint', q: 'An experiment\'s model endpoint gets 3 requests a day. What should you do?',
      options: ['Keep it provisioned 24/7', 'Use serverless / scale-to-zero, or delete it', 'Add a second instance for safety'], answer: 1,
      why: 'Provisioned endpoints bill every hour; idle ones are pure waste.' },
    { lesson: 'gpu_cluster', q: 'A GPU notebook is idle every evening. Cheapest habit?',
      options: ['Auto-stop idle notebooks and set budget alerts', 'Upgrade to a bigger GPU', 'Keep it running so it starts faster'], answer: 0,
      why: 'Idle GPUs burn cash by the hour; auto-stop and alerts catch them.' },
    { lesson: 'data_transfer', q: 'Which data transfer is usually free on AWS?',
      options: ['Data out to the internet', 'Data into AWS', 'Data between regions'], answer: 1,
      why: 'Ingress is free; egress and cross-zone hops are billed per GB.' },
    { lesson: 'graviton', q: 'Moving a typical Linux web service to AWS Graviton (Arm) instances usually...',
      options: ['Costs more but runs faster', 'Gives up to ~40% better price performance', 'Only works for Windows apps'], answer: 1,
      why: 'AWS cites up to 40% better price performance than comparable x86 instances.',
      no: ['Graviton instances are usually cheaper per hour than comparable x86 ones.', null, 'Graviton is Arm-based and runs Linux workloads, not Windows.'] },
    { lesson: 'untagged', q: 'A $4,000 charge shows up with no tags. Lasting fix?',
      options: ['Ask in chat who owns it every month', 'Enforce tags with tag policies and auto-tagging', 'Delete everything untagged at once'], answer: 1,
      why: 'Policy beats memory: required tags give every dollar an owner automatically.',
      no: ['Chasing owners by hand repeats every month.', null, 'Deleting blindly can break production; find the owner first.'] },
    { lesson: 'lifecycle_policy', q: 'Old EBS snapshots keep piling up. Best fix?',
      options: ['A Data Lifecycle Manager policy with retention', 'Take snapshots more often', 'Copy them to another region'], answer: 0,
      why: 'A retention policy deletes old snapshots on schedule, without anyone remembering.',
      no: [null, 'More snapshots, bigger bill.', 'A cross-region copy adds storage and transfer charges.'] },
    { lesson: 'snapshot', q: 'You deregister an old AMI. What happens to its EBS snapshots?',
      options: ['They are deleted automatically', 'They keep billing until you delete them', 'They become free'], answer: 1,
      why: 'Snapshots outlive their AMI and bill until someone removes them.',
      no: ['AWS does not delete them for you.', null, 'Snapshot storage is billed per GB-month, used or not.'] },
    { lesson: 'aws_credits', q: 'Your startup has $100k in cloud credits. Smart habit?',
      options: ['Spend freely, it is free money', 'Track spend as if it were real money', 'Ignore cost tools until credits run out'], answer: 1,
      why: 'Credits expire; habits formed on free money get expensive the day they run out.',
      no: ['Credits expire, and the architecture built on them keeps billing afterwards.', null, 'Learning cost tools late means learning them during a cash crunch.'] },
    { lesson: 'ri_spiky', q: 'Traffic triples on weekdays and drops to almost zero at night. How much should you commit to?',
      options: ['The weekday peak', 'The steady baseline that always runs', 'Nothing, On-Demand only'], answer: 1,
      why: 'Commit to the floor you always use; cover the peaks On-Demand or with Spot.',
      no: ['Committing to the peak means paying for idle capacity every night.', null, 'Skipping commitments leaves the always-on baseline at full price.'] },
    { lesson: 'spot_db', q: 'Which workload is the worst fit for Spot Instances?',
      options: ['CI test runners', 'A production primary database', 'Image-rendering batch jobs'], answer: 1,
      why: 'Spot can vanish with 2 minutes notice: fine for restartable work, risky for a stateful primary database.',
      no: ['CI jobs simply rerun if interrupted.', null, 'Rendering jobs can checkpoint and resume.'] },
    { lesson: 'cache_dynamic', q: 'Your prompt starts with the current timestamp, then 5,000 tokens of fixed instructions. Why is caching not saving money?',
      options: ['The cache is too small', 'The changing text at the start breaks the cached prefix', 'Cached reads cost more than normal input'], answer: 1,
      why: 'The cache matches from the start of the prompt: put changing text after the fixed part.',
      no: ['Size is not the issue; the prefix changes on every call.', null, 'Cache reads cost a fraction of normal input; here nothing is ever read.'] },
  ];
  // "Why not?" for each wrong option of the first 21 questions (null = the right answer). Elaborated feedback:
  // naming why a tempting answer fails fixes the misconception, not just the score.
  const WHY_NOT = [
    ['Spot can be reclaimed at any time: wrong for an always-on database.', null, 'Flexibility costs full price, and a steady 3-year load does not need it.'],
    [null, 'A 3-year commitment for a few hours a night pays for all the idle hours.', 'Bigger On-Demand costs more; the job tolerates interruptions, so Spot fits.'],
    ['Spot runs on the same hardware as On-Demand; speed is not the issue.', null, 'Spot prices move slowly with supply and demand, not by time of day.'],
    ['Committing first locks in a discount on a box that is too big.', null, 'At 8% CPU it needs less capacity, not more.'],
    ['That describes a Standard Reserved Instance, not a Compute Savings Plan.', null, 'Savings Plans count dollars per hour, not servers.'],
    [null, 'A bigger instance raises the price of hours nobody uses.', 'Reserving pays for all 168 hours a week, including the ~118 nobody works.'],
    [null, 'A deleted bucket stores nothing, so it bills nothing.', 'Lambda bills per request and duration; a deleted function has neither.'],
    ['Tags are labels; they do not change performance.', null, 'Servers start fine without tags, which is exactly why untagged spend piles up.'],
    [null, 'io2 is premium high-IOPS storage: more expensive, not less.', 'A bigger volume costs more every month.'],
    [null, 'A second copy doubles the storage bill.', 'Manual work does not scale and leaves data in the priciest tier.'],
    ['A NAT Gateway charges per GB processed at any size.', null, 'Private servers cannot use an internet gateway directly; that is why they use the NAT.'],
    [null, 'A bigger model costs more per token for the same repeated instructions.', 'max_tokens limits output; it does nothing about repeated input.'],
    ['Real-time pays full price for work that can wait until morning.', null, 'The largest model multiplies the cost of 200,000 simple labels.'],
    ['Frontier models cost far more per token for a yes/no task.', null, 'Two large models double the cost of an easy decision.'],
    [null, 'Sending it twice doubles the input bill.', 'A bigger window lets you send more tokens, and you pay for every one.'],
    [null, 'A faster model just loops faster.', 'Logs explain the bill afterwards; they do not stop it.'],
    [null, 'A bigger model costs more for the same 50 answers.', 'Temperature changes randomness, not price.'],
    ['Input is the cheaper side on current Claude models.', null, 'Output is priced at 5x input on current Claude models.'],
    ['Provisioned capacity bills every hour, even for 3 requests a day.', null, 'A second instance doubles the idle bill.'],
    [null, 'A bigger GPU idles at a higher hourly price.', 'Saving a minute of startup costs a night of GPU hours.'],
    ['Egress to the internet is billed per GB.', null, 'Data between regions is billed per GB.'],
  ];
  WHY_NOT.forEach((no, i) => { QUIZ[i].no = no; });

  /* ---------------- monthly missions: one goal per month, tied to one idea ---------------- */
  const MISSIONS = [
    { title: 'Commit to your baseline', kinds: ['savings_plan', 'reserved_instance'], need: 2, teach: 'Savings Plans and RIs are the biggest single lever on steady compute.' },
    { title: 'Spring cleaning', kinds: ['zombie_cleanup', 'rightsizing', 'gp3_upgrade'], need: 3, teach: 'Clean up and rightsize first, then negotiate the rate.' },
    { title: 'Cheaper bytes', kinds: ['s3_tiering', 'gp3_upgrade'], need: 2, teach: 'Storage tiers and gp3 cut the bill with zero code changes.' },
    { title: 'Tag two resources', kinds: ['tag_fix'], need: 2, teach: 'Tags turn mystery charges into someone\'s to-do list.' },
    { title: 'Cheaper compute', kinds: ['spot_instance', 'graviton'], need: 2, teach: 'Spot for restartable work and Graviton for the rest.' },
    { title: 'Two AI cost savers', kinds: ['prompt_caching', 'batch_api'], need: 2, teach: 'Cache repeated input and batch anything that can wait.' },
    { title: 'Right model, right size', kinds: ['model_routing', 'output_cap'], need: 2, teach: 'Small models for easy tasks, capped outputs for every task.' },
    { title: 'Never pay twice', kinds: ['response_cache', 'prompt_caching'], need: 2, teach: 'Cache answers and prompts: pay once for repeated work.' },
  ];
  function mission(monthIndex, seed, track) {
    const pool = MISSIONS.filter(m => inTrack(m.kinds[0], track));
    const m = pool[(monthIndex + (seed || 0)) % pool.length];
    return { title: m.title, kinds: m.kinds, need: m.need, teach: m.teach, got: 0, done: false };
  }

  /* ---------------- "What would this save me?" calculator ranges (share of the monthly bill) ---------------- */
  // ponytail: rough planning ranges from public FinOps guidance, not a quote; they overlap, so the UI never sums them.
  const CALC = {
    cloud: [['savings_plan', 'Savings Plans / RIs on steady compute', 0.10, 0.25], ['rightsizing', 'Rightsize oversized instances', 0.05, 0.15],
            ['zombie_cleanup', 'Delete idle and orphaned resources', 0.03, 0.10], ['dev_env', 'Schedule dev/test off at night', 0.02, 0.08],
            ['spot_instance', 'Spot for restartable work', 0.02, 0.10], ['graviton', 'Move to Graviton', 0.02, 0.08],
            ['s3_tiering', 'Storage tiering and gp3', 0.01, 0.05], ['vpc_endpoint', 'VPC endpoints instead of NAT', 0.00, 0.03]],
    ai: [['model_routing', 'Route easy tasks to smaller models', 0.15, 0.50], ['prompt_caching', 'Prompt caching', 0.10, 0.40],
         ['batch_api', 'Batch API for work that can wait', 0.05, 0.25], ['response_cache', 'Cache repeat answers', 0.05, 0.20],
         ['context_bloat', 'Trim resent context', 0.05, 0.20], ['output_cap', 'Cap output tokens', 0.03, 0.10]],
  };

  // The 30-second knowledge check: one cloud rate lever, one usage lever, one AI lever.
  const CHECK_SET = [0, 5, 11];
  function quizFor(lessonId) { return QUIZ.filter(q => q.lesson === lessonId); }
  // Questions about an item the player picked up or near-missed in the month that just ended (met: lesson id -> true).
  function quizForMonth(met, track, skip) { return QUIZ.filter(q => met && met[q.lesson] && inTrack(q.lesson, track) && !(skip && skip.has(q))); }

  /* ---------------- humor: one-liners about what each trap actually costs (concept-tied, never random) ---------------- */
  const QUIPS = {
    ri_spiky: ['You committed to three years. The traffic committed to three weeks.'],
    spot_db: ['Your database got a 2-minute warning. Your customers got none.'],
    cache_dynamic: ['The cache has never been hit. It is extremely well rested.'],
    untagged: ['Whose server is this? Nobody\'s. Who pays for it? You.', 'An untagged resource walks into a bar. Nobody pays the tab but you.'],
    dev_env: ['The dev environment worked all weekend. Nobody else did.', 'Lights off when you leave. Servers too.'],
    data_transfer: ['Your data left the building. It sent you the bill.', 'Bytes are free to check in. Checking out costs extra.'],
    gpu_cluster: ['It is warm in here. That is the GPU cluster nobody turned off.', 'Someone fine-tuned a model on a Friday. It is now Monday.'],
    context_bloat: ['You sent the whole novel again. The model read it again. You paid again.', 'Every message carried the entire chat history. Like mailing your diary to ask the time.'],
    runaway_agent: ['The agent tried 4,000 times. Persistence is not a budget strategy.', 'An AI loop never sleeps, and neither does its invoice.'],
    snapshot: ['Backups of backups of backups. Very safe. Very expensive.', 'Snapshot hoarders anonymous meets on Tuesdays.'],
    idle_endpoint: ['The model endpoint served zero requests today. It still sent an invoice.', 'Open 24/7, no customers, full rent.'],
    data_charge: ['Toll booth ahead. Exact change only.', 'The NAT Gateway thanks you for your contribution.'],
  };
  const quipCursor = Object.create(null);
  function quip(itemId) {
    const list = QUIPS[itemId];
    if (!list) return null;
    const n = quipCursor[itemId] || 0;
    quipCursor[itemId] = n + 1;
    return list[n % list.length];
  }

  /* ---------------- streak tiers, career ranks, achievements ---------------- */
  // Streak: greens in a row without a spike. Each tier raises the points multiplier.
  const STREAK_TIERS = [
    { at: 3, mult: 1.5, name: 'Frugal' },
    { at: 6, mult: 2, name: 'Penny Pincher' },
    { at: 9, mult: 2.5, name: 'Budget Whisperer' },
    { at: 12, mult: 3, name: "CFO's Favorite" },
    { at: 16, mult: 3, name: 'Chief Penny Officer' },
  ];
  function streakTier(n) {
    let t = null;
    for (const tier of STREAK_TIERS) if (n >= tier.at) t = tier;
    return t;
  }

  // Career title from total Savings (USD).
  const RANKS = [
    [0, 'Cloud Intern', 'Still thinks the cloud is free.'],
    [5000, 'Tag Wrangler', 'Knows whose server is whose.'],
    [15000, 'Rightsizing Ranger', 'Has never met an idle CPU it liked.'],
    [35000, 'Cost Ninja', 'Strikes waste before it hits the invoice.'],
    [70000, 'FinOps Jedi', 'The forecast bends to their will.'],
    [110000, 'Chief Penny Officer', 'The CFO asks THEM for advice.'],
  ];
  function rank(savingsUSD) {
    let r = RANKS[0];
    for (const x of RANKS) if (savingsUSD >= x[0]) r = x;
    return { title: r[1], line: r[2] };
  }

  // Achievements: test(run) gets { collected, spikes, nearMiss, bestStreak, bossWins, learned, cheapMonth }.
  const ACHIEVEMENTS = [
    { id: 'ghost', name: 'Ghostbuster', desc: 'Cleaned up 3 zombie resources', test: r => (r.collected.zombie_cleanup || 0) >= 3 },
    { id: 'cache', name: 'Cache Money', desc: 'Used Prompt Caching 3 times', test: r => (r.collected.prompt_caching || 0) >= 3 },
    { id: 'spot', name: 'Fly Standby', desc: 'Caught 3 Spot Instances before they were reclaimed', test: r => (r.collected.spot_instance || 0) >= 3 },
    { id: 'ri', name: 'Commitment Issues', desc: 'Signed 3 Reserved Instance contracts', test: r => (r.collected.reserved_instance || 0) >= 3 },
    { id: 'tag', name: "Tag, You're It", desc: 'Fixed 5 untagged resources', test: r => (r.collected.tag_fix || 0) >= 5 },
    { id: 'gpu', name: 'Not Today, GPU', desc: 'Brushed past a GPU cluster without touching it', test: r => (r.nearMiss.gpu_cluster || 0) >= 1 },
    { id: 'dodge', name: 'Matrix Mode', desc: '10 close calls in one run', test: r => r.nearMissTotal >= 10 },
    { id: 'streak', name: 'Streak Freak', desc: "Reached a 12-pickup streak (CFO's Favorite)", test: r => r.bestStreak >= 12 },
    { id: 'ai', name: 'Token Economist', desc: 'Learned all three AI saving techniques', test: r => ['prompt_caching', 'batch_api', 'model_routing'].every(k => r.learned[k]) },
    { id: 'credits', name: 'Free Money Finder', desc: 'Grabbed the rare AWS Credits', test: r => (r.collected.aws_credits || 0) >= 1 },
    { id: 'clean', name: 'Squeaky Clean', desc: 'Closed a month without a single cost spike', test: r => r.cleanMonth },
    { id: 'beast', name: 'Beast Mode', desc: 'Defeated the NAT Gateway Beast', test: r => r.bossWins.indexOf('nat_beast') !== -1 },
    { id: 'hydra', name: 'Hydra Slayer', desc: 'Outlasted the Snapshot Hydra', test: r => r.bossWins.indexOf('snapshot_hydra') !== -1 },
  ];

  /* ---------------- verdicts ---------------- */
  const VERDICTS = {
    excellent: ['Finance is mildly impressed.', 'Approved without a meeting.'],
    good: ['Acceptable. Nobody will mention it, which is the goal.', 'Within budget. The CFO nodded once.'],
    fair: ['Reviewed. A follow-up meeting has been scheduled.', 'Within budget, barely. The forecast is watching.'],
    bad: ['Over budget. Please explain line 4.', 'Flagged by Finance. Reply-all incoming.'],
    disaster: ['Escalated. The board has questions.', 'Finance printed this one out. On purpose.'],
  };
  const verdictCursor = Object.create(null);

  function verdict(ratio) {
    const eco = CS.CONFIG.economy;
    let r = Number(ratio);
    if (Number.isNaN(r)) r = 1;
    let i = 0;
    while (i < eco.verdictTiers.length && r >= eco.verdictTiers[i]) i++;
    const tier = eco.tierNames[i];
    const lines = VERDICTS[tier];
    const n = verdictCursor[tier] || 0;
    verdictCursor[tier] = n + 1;
    return { tier, text: lines[n % lines.length] };
  }

  /* ---------------- offline CFO pool (SPEC 9.7) ---------------- */
  const POOLS = {
    breached: [
      'The ceiling didn\'t move. You did.',
      'Forecast at {forecast}%. Finance has stopped calling it a forecast.',
      'We budgeted for growth. We did not budget for this.',
      'I\'ve seen bills like this. Usually right before a reorg.',
      'The cloud\'s elasticity goes both ways, apparently.',
      '{month}, and the budget line found you first.',
    ],
    audit: [
      'Nothing gets past the auditors. Especially not your own tail.',
      'Tagged or untagged, it doesn\'t matter when you\'re in the wall.',
      'The audit took one look and closed the laptop.',
      'You saved {savings}. The wall saved itself.',
      'A clean exit, if by clean you mean sudden.',
      'Infra down, spend up, quarter over.',
    ],
    good: [
      'Finance is mildly impressed. Don\'t let it go to your forecast.',
      'Under budget in {month}. I\'ll allow a modest celebration, no catering.',
      'Waste at {waste}%. Somebody has been reading the dashboards.',
      'The first invoice I\'ve enjoyed opening since 2019.',
    ],
    bad: [
      '{waste}% waste. We are paying rent on servers nobody lives in.',
      'This invoice has more line items than our product has features.',
      'I don\'t need the breakdown. I can hear the bill from here.',
      'If untagged resources were revenue, we\'d be public by now.',
    ],
    bossDefeated: [
      'The NAT Gateway Beast is down. Per-GB processing fees everywhere are in mourning.',
      'Hydra contained. Lifecycle policies: the sequel nobody asked for and everyone needed.',
      'You defeated a billing anomaly. Put it on your résumé, not on the invoice.',
    ],
    victory: [
      'Twelve months, {savings} saved. Take the rest of the fiscal year off, metaphorically.',
      'Grade {grade}. I\'m telling the board it was my idea.',
      'A whole year under the ceiling. I\'d frame this invoice if framing weren\'t an expense.',
      'You optimized the cloud. Now do the office snacks.',
    ],
  };
  // Only reached if a template's value is missing and no other template in the pool can be used.
  const PLACEHOLDER_DEFAULTS = { forecast: '0', month: 'this month', savings: '$0', waste: '0', grade: 'C' };
  const HISTORY = 5;
  const recent = [];   // last templates shown, oldest first, shared across all pools

  const isNum = v => typeof v === 'number' && Number.isFinite(v);

  function monthFullName(ctx) {
    const months = CS.CONFIG.months;
    const i = ctx.monthIndex;
    if (Number.isInteger(i) && i >= 0 && i < months.length) return months[i].full;
    const abbr = typeof ctx.month === 'string' ? ctx.month.toUpperCase() : '';
    for (let k = 0; k < months.length; k++) if (months[k].name === abbr) return months[k].full;
    return null;
  }

  function placeholderValues(ctx) {
    return {
      forecast: isNum(ctx.forecastPct) ? String(Math.round(ctx.forecastPct)) : null,
      month: monthFullName(ctx),
      savings: isNum(ctx.savingsUSD) ? CS.util.fmtUSD(ctx.savingsUSD) : null,
      waste: isNum(ctx.wastePct) ? String(Math.round(ctx.wastePct)) : null,
      grade: typeof ctx.grade === 'string' && ctx.grade ? ctx.grade : null,
    };
  }

  function needs(template) {
    const out = [];
    template.replace(/\{(\w+)\}/g, (m, k) => { out.push(k); return m; });
    return out;
  }

  function poolFor(ctx) {
    const reason = ctx.reason;
    if (ctx.event === 'victory') return POOLS.victory;
    if (ctx.event === 'game_over' || reason === 'BUDGET BREACHED' || reason === 'AUDIT FAILED') {
      return reason === 'AUDIT FAILED' ? POOLS.audit : POOLS.breached;
    }
    if (ctx.boss && ctx.boss.defeated) {
      const name = ctx.boss.name || '';
      const other = /NAT/i.test(name) ? /Hydra/ : /Hydra/i.test(name) ? /NAT/ : null;
      if (!other) return POOLS.bossDefeated;   // never a Hydra line for the NAT Beast, and vice versa
      return POOLS.bossDefeated.filter(t => !other.test(t));
    }
    const inv = ctx.invoice;
    const goodBelow = CS.CONFIG.economy.verdictTiers[1];   // 0.85
    return inv && isNum(inv.ratio) && inv.ratio < goodBelow ? POOLS.good : POOLS.bad;
  }

  function cfoLine(context) {
    const ctx = context && typeof context === 'object' ? context : {};
    const pool = poolFor(ctx);
    const vals = placeholderValues(ctx);
    const usable = pool.filter(t => needs(t).every(k => vals[k] !== null));
    const candidates = usable.length ? usable : pool;
    const fresh = candidates.filter(t => recent.indexOf(t) === -1);
    let template;
    if (fresh.length) {
      template = fresh[Math.floor(Math.random() * fresh.length)];
    } else {
      // Every candidate was shown within the last 5 lines: reuse the one shown longest ago.
      template = candidates[0];
      for (let i = 1; i < candidates.length; i++) {
        if (recent.lastIndexOf(candidates[i]) < recent.lastIndexOf(template)) template = candidates[i];
      }
    }
    recent.push(template);
    while (recent.length > HISTORY) recent.shift();
    return template.replace(/\{(\w+)\}/g, (m, k) => (vals[k] !== null && vals[k] !== undefined ? vals[k] : PLACEHOLDER_DEFAULTS[k]));
  }

  /* ---------------- boss lore ---------------- */
  const LORE = {
    nat_beast: {
      title: 'JUNE — NAT GATEWAY BEAST',
      line: 'Private subnets reach the internet and S3 through the NAT, and it charges per gigabyte.',
      blurb: 'Every byte your private subnets send to the internet passes through the NAT Gateway, and it charges per gigabyte processed on top of the hourly fee. It grows quietly until one service starts talking to S3 through it. Teams defeat it with VPC endpoints, so the traffic never touches the NAT.',
    },
    snapshot_hydra: {
      title: 'DECEMBER — SNAPSHOT HYDRA',
      line: 'Every snapshot you ignore makes two more.',
      blurb: 'EBS snapshots are incremental, so each one looks cheap. Nobody deletes them, automation creates more, and by December the account holds thousands. Lifecycle policies cut the heads off: expire what nobody restores.',
    },
  };
  const LORE_GENERIC = { title: 'COST ANOMALY', line: 'Something is billing.', blurb: 'Something is billing.' };   // unknown boss id

  function lore(bossId) {
    const src = Object.prototype.hasOwnProperty.call(LORE, bossId) ? LORE[bossId] : LORE_GENERIC;
    return { title: src.title, line: src.line, blurb: src.blurb };
  }

  /* ---------------- glossary and how-to ---------------- */
  const glossary = [
    { term: 'FinOps', def: 'the practice of making cloud spend a shared, measured responsibility.' },
    { term: 'Spend Forecast', def: 'projected spend for the period versus budget.' },
    { term: 'Budget Ceiling', def: 'the amount Finance agreed to; above it, you explain yourself.' },
    { term: 'Savings Plan', def: 'a $/hour commitment that discounts compute flexibly.' },
    { term: 'Reserved Instance', def: 'a 1- or 3-year commitment to a specific instance family and region.' },
    { term: 'Rightsizing', def: 'matching an instance to what the workload uses.' },
    { term: 'Zombie resource', def: 'something still billing that nobody uses.' },
    { term: 'Cost allocation tag', def: 'metadata that lets spend be attributed to an owner.' },
    { term: 'NAT Gateway', def: 'managed outbound internet access that bills per GB processed.' },
    { term: 'Lifecycle policy', def: 'a rule that expires or tiers data automatically.' },
    { term: 'Spot Instance', def: 'spare cloud capacity sold at a deep discount that can be reclaimed at short notice.' },
    { term: 'Token', def: 'the unit AI models bill by: a short chunk of text, often part of a word, of input or output.' },
    { term: 'Prompt caching', def: 'reusing a repeated prompt prefix so later calls read it at a fraction of the price.' },
    { term: 'Batch API', def: 'asynchronous AI processing at a discount for work that can wait.' },
    { term: 'Rate vs Usage', def: 'the two FinOps levers: pay less per unit (commitments, Spot) or use less (rightsizing, cleanup).' },
    { term: 'Model routing', def: 'sending each request to the cheapest model that can handle it well.' },
  ];

  // SPEC 5.8, six lines. Glyphs are plain text characters (no emoji).
  const howTo = [
    { glyph: '← ↑ → ↓', text: 'Move with the arrow keys or WASD. On a phone, swipe on the board.' },
    { glyph: '◆', text: 'Green items are savings. Collect them.' },
    { glyph: '?', text: 'Red items are spend. Avoid them.' },
    { glyph: '╌╌', text: 'The Budget Ceiling follows your Spend Forecast.' },
    { glyph: '✦', text: 'Every item teaches a real way to cut cloud and AI costs. Read the tips, then the Field Guide.' },
    { glyph: '⬚', text: 'Dashed amber outline: looks like a saving, but it is a trap (a good technique used in the wrong place).' },
    { glyph: '◎', text: 'Each month has a mission. Finish it for a bonus.' },
    { glyph: '★', text: 'Survive twelve months.' },
  ];

  CS.content = { tip, verdict, cfoLine, lore, glossary, howTo, lesson, lessonIds: LESSON_IDS, fact, quip, streakTier, rank, achievements: ACHIEVEMENTS,
                 quiz: QUIZ, quizFor, quizForMonth, checkSet: CHECK_SET.map(i => QUIZ[i]), todo, inTrack, topicOf, mission, calc: CALC };
})();
