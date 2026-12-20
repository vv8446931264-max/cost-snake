# Step 11a: teaching accuracy review

Scope: every item name (01-config.js `items`), and in 07-content.js the TIPS, LESSONS (headline / how / fact / inGame),
ACTIONS, FACTS, FACTS_AI, QUIZ (+ WHY_NOT / `no`), MISSIONS, CALC, QUIPS, CFO POOLS, LORE, glossary and howTo.
Also the "what-if" lines in 18-main.js. Read as a cloud engineer who knows AWS and LLM API pricing.

Sources checked live on 2026-12-20: the Anthropic pricing page (platform.claude.com/docs/en/about-claude/pricing)
and the AWS Savings Plans FAQ (aws.amazon.com/savingsplans/faq). Everything else is from my own knowledge of AWS
documentation; claims I could not confirm are marked **needs source** and left unchanged.

Verdicts: **OK** = correct as written. **FIXED** = wrong, dated or oversimplified, and I am sure of the fix.
**NEEDS SOURCE** = plausible, not changed, should be checked against a citation. **NOTE** = opinion / humor / out of scope.

## Fixed (16)

| # | Where | Claim (before) | Verdict | Change |
|---|---|---|---|---|
| 1 | LESSONS.reserved_instance.fact | "Savings Plans do not cover RDS, ElastiCache or Redshift, so databases are reserved this way." | Dated: AWS now sells Database Savings Plans (Aurora, RDS, DynamoDB, ElastiCache Valkey; up to 35% off, per the AWS FAQ). Redshift is still not covered. | "EC2 Reserved Instances save up to 72% versus On-Demand. Database Savings Plans now cover RDS too, but top out at 35%, so steady databases are often still reserved." |
| 2 | LESSONS.savings_plan.how | "...any instance family, any region, even Fargate and Lambda." | Oversimplified: only a *Compute* Savings Plan is family/region-flexible and covers Fargate and Lambda; EC2 Instance Savings Plans (the 72% figure) are locked to a family in one region. | Names the Compute Savings Plan explicitly. |
| 3 | TIPS.savings_plan[2] (also SPEC 10, test/s4) | "Savings Plans follow usage across regions and families. RIs don't." | Same oversimplification. | "Compute Savings Plans follow usage across regions and families. RIs don't." SPEC.md and the s4 pin updated to match. |
| 4 | LESSONS.prompt_caching.fact | "cached input reads cost 10% of the normal input price." | Dated: still 0.1x on most models, but 0.05x on Opus 5.5 / Sonnet 5.5 and 0.025x on Fable / Mythos 5.1-5.2 (Anthropic pricing page). | "...cost 10% of the normal input price, and less on the newest models." |
| 5 | TIPS.prompt_caching[0] | "cached reads cost ~10%." | Same. | "Cache the long prompt you resend: cached reads cost 10% or less." |
| 6 | QUIZ prompt_caching `why` | "Cached input is read at about 10% of the normal input price." | Same. | "...at 10% of the normal input price or less." |
| 7 | FACTS_AI[0] | "Prompt caching can cut the cost of re-sent AI context by up to 90%." | Dated cap: reads are now 95-97.5% cheaper on the newest models. | "...by 90% or more." |
| 8 | LESSONS.model_routing.fact | "Small AI models can cost 5 to 40 times less per token than the largest ones." | Dated range: Haiku 5.5 $0.10/MTok input vs Fable 5.2 $8 = 80x; Haiku 4.5 vs Opus 4.5 = 5x. | "5 to 80 times". |
| 9 | QUIZ model_routing `why` | "5-40x less per token" | Same. | "5-80x". |
| 10 | glossary "Token" | "roughly three-quarters of a word" | Dated: Claude 4.7+ uses a tokenizer that makes ~30% more tokens for the same text (Anthropic pricing page), so the old 0.75 words/token rule no longer holds. | "a short chunk of text, often part of a word, of input or output." |
| 11 | TIPS.dev_env[1] (also SPEC 10) | "about 65% of the hours are idle." | Inconsistent with the lesson, fact and quiz (50 of 168 office hours = 70% off). | "about 70%". SPEC.md updated. |
| 12 | LESSONS.s3_tiering.how / TIPS.s3_tiering[1] | "No retrieval fees." | Oversimplified: true, but Intelligent-Tiering adds a per-object monitoring fee and objects under 128 KB are never tiered, which is exactly why it can lose money on small-object buckets. | how adds both caveats; tip says "No retrieval fees; small monitoring fee." |
| 13 | LESSONS.snapshot.fact | "Deregistering an AMI does not delete its EBS snapshots." | Oversimplified: EC2 now offers an opt-in to delete the associated snapshots on deregister; the default is still to keep them. | "By default, deregistering an AMI does not delete its EBS snapshots..." |
| 14 | LORE.nat_beast.line (also SPEC 4.8, test/s4) | "Every byte your private subnets send out goes through the NAT" | Wrong as stated: traffic inside the VPC, or via gateway endpoints, never touches the NAT (that is the boss's own lesson). | "Private subnets reach the internet and S3 through the NAT, and it charges per gigabyte." SPEC.md and the s4 pin updated. |
| 15 | POOLS.bossDefeated[0] (also SPEC 9.7, test/s4) | "Egress fees everywhere are in mourning." | Wrong term: the NAT Gateway charge is a per-GB *processing* fee, separate from data-transfer-out (egress). | "Per-GB processing fees everywhere are in mourning." SPEC.md and the s4 pool list updated. |
| 16 | QUIZ zombie_cleanup option | "A terminated Lambda function" | Wrong term: Lambda functions are deleted, not terminated (the WHY_NOT line already says "deleted"). | "A deleted Lambda function". |

Minor wording fix (not a fact): FACTS "S3 Intelligent-Tiering moved data nobody touched" changed to present tense "moves data nobody touches".

## One-sentence lessons (brief section 8)

Every LESSONS entry (28 Field Guide lessons + data_charge) now has `short`: one sentence, at most 90 characters,
written from the corrected facts. `CS.content.lesson(id).lesson` now returns `short` (with `how` as fallback), so the
HUD lesson readout that appears after a pickup shows the short line; the Field Guide, invoice "Learned this month",
read-aloud, lesson film and the narrator still use the long `how`. `short` is also exposed on the lesson object.
test/s4 gained one check: every lesson has a one-sentence `short` of at most 90 chars and it is what `lesson` returns.

## Quiz bank consistency

All 29 questions keep `no` arrays aligned to `options` (null exactly at `answer`): verified by the existing s4 check
(passes). The only option text changed is #16 above, which keeps its index, answer and WHY_NOT line.

## Checked and correct (OK, 52)

AWS
- Compute Savings Plans up to 66%; EC2 Instance Savings Plans / RIs up to 72%; Compute SP covers Fargate and Lambda (AWS FAQ).
- RIs are 1 or 3 years; Convertible RIs trade discount for flexibility; commit to the baseline, not the peak.
- A commitment bills every hour of its term, used or not (ri_spiky fact).
- Within an EC2 family each size down roughly halves the hourly price; Compute Optimizer recommends sizes from usage.
- Spot up to 90% off; 2-minute interruption notice; Spot prices move with long-term supply and demand, not time of day; same hardware as On-Demand.
- Graviton "up to 40% better price performance than comparable x86" is AWS's own published claim (quoted as such).
- gp3 is 20% cheaper per GB than gp2 ($0.08 vs $0.10 in us-east-1), includes 3,000 IOPS and 125 MB/s, and the change is live via Elastic Volumes.
- io2 is more expensive than gp3 (WHY_NOT).
- Intelligent-Tiering: 40% lower after 30 days without access, 68% after 90 days; no retrieval fees.
- S3 Glacier Deep Archive about $1 per TB-month ($0.00099/GB); archive about 95% cheaper than S3 Standard ($0.023/GB).
- Public IPv4 addresses billed since 1 February 2024 at $0.005/hour (about $3.65/month), attached or not.
- Unattached EBS volumes and a stopped instance's volumes keep billing; idle load balancers bill hourly.
- Cost allocation tags must be activated in the Billing console before they appear in Cost Explorer.
- Tag policies and SCPs as the enforcement mechanism.
- NAT Gateway bills per hour and per GB processed, including traffic to AWS services in the same region.
- Gateway VPC endpoints for S3 and DynamoDB have no hourly or data-processing charge (interface endpoints do; the copy says "gateway" throughout).
- Private subnets cannot use an internet gateway directly; a NAT Gateway has no sizes.
- Data into AWS is free; inter-AZ about $0.01/GB in each direction; internet egress and inter-region are billed per GB.
- Data Lifecycle Manager can expire EBS snapshots on a schedule; snapshots are incremental.
- Instance Scheduler on AWS is the correct solution name; 50 of 168 hours = about 70% less runtime.
- SageMaker real-time endpoints bill per instance-hour with zero traffic; serverless / scale-to-zero options exist.
- AWS Activate has offered eligible startups up to $100,000 in credits ("has offered" is hedged correctly).
- FinOps Foundation phases Inform / Optimize / Operate; Rate vs Usage optimization levers.
- Dropbox about $75M saved over two years (2018 S-1); 37signals estimated about $7M over five years (their 2023 estimate).

Anthropic / LLM (checked against the Anthropic pricing page)
- Output tokens cost 5x input on every current Claude model; "Opus 5.5 is $4 in vs $20 out per million" is exact.
- 5-minute cache write is 1.25x base input; an unread cache only costs the write.
- Caches match a prefix from the start of the prompt, so changing text first breaks it.
- Batch API is 50% off input and output, results within 24 hours.
- Workspace spend limits exist in the Console.
- Context arithmetic: 100,000 tokens x 1,000 calls = 100M input tokens.
- A cached answer (response cache) costs no model tokens.

Item names in 01-config.js: all 29 are accurate AWS / FinOps / LLM terms ("Rightsizing Rec", "gp2 → gp3 Upgrade",
"S3 Intelligent-Tiering", "VPC Endpoint", "Batch API", etc.). No changes.

18-main.js "what-if" lines (EC2 Savings Plan -30%, EKS batch on Spot -60%, AI via Batch API -50%, RDS Reserved -35%):
stated in code as typical, not maximum, discounts; all within the published ranges. No changes.

## Needs source (not changed, 9)

1. FACTS / untagged fact: Flexera State of the Cloud "roughly 27-32% of cloud spend is wasted". Matches my memory of the 2022-2024 reports; cite the year.
2. OpenAI batch API is also 50% off with a 24-hour window (LESSONS.batch_api.fact). I believe this is current; not checked live.
3. TIPS.gpu_cluster "One 8-GPU instance can cost more per day than an engineer." Depends on instance (p5 vs p4d), 2025 GPU price cuts and salary assumptions.
4. LESSONS.gpu_cluster.fact "tens of dollars an hour: six figures a year". Consistent with p4d/p5 On-Demand prices I know, but prices change.
5. FACTS / FACTS_AI "Routing simple AI requests to a smaller model is often the single biggest AI cost saving." Practitioner opinion, no single source.
6. TIPS.untagged "Tag coverage below 80% means your showback report is fiction." Rule of thumb.
7. CALC planning ranges (share of bill per technique). Already labelled in code as rough ranges, not a quote.
8. LESSONS.response_cache: "a 30% hit rate cuts that part of the bill by 30%" is arithmetic, but semantic ("similar question") caching adds an embedding call, so the saving is slightly under 30%.
9. LESSONS.graviton.how "Most Java, Python, Node.js and container apps run as-is". True for interpreted / JVM code; native dependencies need Arm builds (the text says so). Fine, but "most" is unquantified.

## Notes (not changed)

- MISSIONS "Cut AI spend 30%": the name claims a measured 30% reduction that the mission does not measure. The brief assigns mission names to step 2 (trust fixes), so I left it for that step.
- TIPS.data_transfer "Egress to the internet is the most expensive byte you own": hyperbole, but directionally right ($0.09/GB vs $0.01-0.02 for other paths). Kept as a tip voice.
- Two tips exceed the SPEC's 72-character tip limit (s4 reports them as info only): savings_plan (74, after adding "Compute"), zombie_cleanup (74, pre-existing). Accuracy took priority over 2 characters.
- CFO, verdict and quip lines are humor; none states a wrong fact except #15 above.
