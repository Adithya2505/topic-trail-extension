# Model benchmark results

Live Gemini API runs. Six fixed tasks per model; same prompt, temperature 0, schema and retry policy. Success means schema-valid output, exact topic and level, three nonempty learning steps; it does not measure teaching quality. The task set covers machine learning, programming and an instruction-like topic.

| Requested model | Success | First-reply valid JSON + schema | All-reply valid JSON + schema | Mean total latency | Estimated cost USD |
|---|---:|---:|---:|---:|---:|
| gemini-2.5-flash | 4/6 | 4/6 | 4/4 | 1.53s | 0.002468 |
| gemini-3.1-flash-lite | 6/6 | 6/6 | 6/6 | 1.49s | 0.002434 |

Latency includes streaming and any validation retry. Cost is a paid-tier token estimate, not a billing statement; free-tier charges can be zero. Rates per million input/output tokens: Flash $0.30/$2.50; 3.1 Flash-Lite $0.25/$1.50. Source: https://ai.google.dev/gemini-api/docs/pricing . Failed HTTP requests have no usage data, so their cost is unknown. Requested model names are recorded; providers may redirect aliases. See raw.json for responses, validation errors and token counts.
