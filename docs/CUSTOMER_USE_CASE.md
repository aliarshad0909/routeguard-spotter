# RouteGuard — Weather-Aware Route Planning for Freight Operations

**Application:** https://routeguard-spotter.vercel.app/

---

## 1. Executive summary

Dispatchers release trucks against forecasts that change during the journey.
The forecast that actually matters is not the one over the yard at departure —
it is the one over each stretch of road at the hour the truck reaches it.

RouteGuard does that comparison. For any origin and destination it pulls up to
three genuinely distinct truck-legal routes, samples the weather every 10, 25
or 50 miles along each one **at that point's estimated arrival time**, and
grades the exposure using a fixed set of wind, rain and snow thresholds that
also account for how heavy the load is.

It then ranks the routes by weather exposure first and travel time last, and
says in plain language why the winner won. Sometimes that is the fastest route.
Often it is not.

The result is a decision a dispatcher can defend: not "the app said so", but
"this route carries five fewer miles of high-wind exposure, and with 42,000 lb
on the trailer that is the one I am willing to release."

---

## 2. Customer persona (illustrative)

> The company below is a composite example used to show how RouteGuard fits a
> working day. It is not a real customer.

**Midwest Regional Freight** — a family-owned carrier based outside Chicago.

- Around 25 tractors running interstate lanes across the Midwest and
  mid-Atlantic
- A mix of light freight (8,000–15,000 lb) and heavy loads (38,000–45,000 lb)
- **Dana**, the dispatcher, releases 15–20 shipments a day, mostly 150–400 mile
  lanes
- No in-house meteorologist. Dana checks a consumer weather app, looks at a
  radar loop, and makes a judgement call
- Drivers call in when conditions deteriorate, which is usually too late to
  re-route

---

## 3. The business challenge

**Weather does not sit still for the length of a trip.** A 4-hour run leaves in
clear conditions and arrives in a squall line that was 200 miles away at
departure. Checking the forecast "for Indianapolis" tells Dana almost nothing
about the 3 hours of road in between.

**Risk is concentrated, not spread evenly.** A route can be completely clear
for 180 miles and carry 25 miles of 40 mph crosswind through open farmland.
Total trip time hides that completely — and those 25 miles are the entire
decision.

**The same weather is not the same risk for every truck.** A 47 mph crosswind
is an uncomfortable but manageable drive for a light load. For a heavily loaded
high-sided trailer it is a rollover risk. Dana has to hold two different
answers in her head for the same road, depending on which trailer is going out.

**Comparing alternatives is slow and inconsistent.** Checking three routes
properly means mentally walking each one against a forecast timeline. Under
pressure it gets skipped, and two dispatchers looking at the same forecast can
reach different conclusions.

**Problems surface too late.** The first signal is often a driver calling in
from the middle of it.

---

## 4. What the dispatcher needs

Before releasing a truck, Dana needs to answer four questions quickly:

1. What are my realistic route options for a truck this size and weight?
2. What weather will this specific truck meet, at the times it will be there?
3. Which route carries the least exposure to dangerous conditions?
4. Is any option bad enough that I should delay departure instead?

---

## 5. A practical customer journey

**Scenario:** a 42,000 lb load from Chicago to Indianapolis, leaving this
afternoon.

**1. Open RouteGuard.** The map opens on the continental US. No login.

**2. Enter the trip.** Dana types "Chicago" and picks *Chicago, IL* from the
suggestions, then "Indianapolis" → *Indianapolis, IN*. She sets the departure
date and time — shown in her own time zone — enters **42000** lb of cargo, and
leaves the checkpoint interval at **every 25 miles**.

> **Cargo, not gross.** Dana enters what is on the trailer. RouteGuard adds a
> standard 32,000 lb tractor-and-trailer tare when it asks the routing provider
> for truck-legal roads, so bridge and weight restrictions are handled on gross
> weight while the risk rules use her cargo figure.

**3. Compare routes.** One click returns up to three distinct truck routes,
drawn on the map in different colours, each with distance, travel time and
arrival time.

**4. Compare travel times.** The ranked cards show the trade-off directly —
typically a faster direct route and one or two longer alternatives.

**5. Inspect the weather checkpoints.** Each route carries coloured dots every
25 miles. Green is Low, yellow Moderate, orange High, red Severe, dark red
No Travel. Clicking one opens the forecast for that point **at the time the
truck would reach it**, with a sentence explaining the grade — for example
*"Moderate risk because wind speed is 28.4 mph."*

**6. Review exposure per route.** Each route card breaks its mileage into risk
bands, so Dana can see at a glance that one route carries 25 miles of High and
another carries none.

**7. Explore the forecast timeline.** A slider previews conditions across the
whole corridor from now to 48 hours ahead. This answers "what if I send it at
6 p.m. instead?" — the weather layer moves, while the route grades stay pinned
to the actual checkpoint arrival times.

**8. Read the recommendation.** RouteGuard names one route and explains the
reason in one line, generated from the real difference between it and the
runner-up.

**9. Preview the drive (optional).** The 3D simulation runs the truck along the
chosen route so Dana can see the corridor and where the risky stretches fall.

**10. Dispatch, re-route, or hold.** If every route is graded No Travel,
RouteGuard recommends nothing and says to delay.

---

## 6. Worked route comparison

> **Illustrative figures**, chosen to show the ranking rules clearly. These are
> not live results — real distances, times and weather change with every run.

| Route | Distance | Duration | Severe miles | High miles |
| --- | --- | --- | --- | --- |
| A | 192 mi | 3h 18m | 15 | 25 |
| B | 218 mi | 4h 05m | 0 | 10 |
| C | 222 mi | 4h 12m | 0 | 5 |

RouteGuard compares in a strict order. Each test only breaks ties left by the
one before it:

1. **Fewest severe miles.** A has 15; B and C have none. **A is out.** Saving
   47 minutes does not buy back 15 miles of severe weather.
2. **Fewest high-risk miles.** B has 10, C has 5. **C wins.**
3. Lowest average risk — not needed, already decided.
4. Shortest travel time — not needed, already decided.

**RouteGuard recommends Route C** — the longest and slowest of the three.

That is the point. A scoring system that blended time and weather into one
number would let a 54-minute saving outweigh severe-weather exposure. Dana's
business does not make that trade, so the tool does not either. Travel time
only ever breaks a tie between routes that are already equally safe.

**If Dana disagrees, she still chooses.** Every route stays visible and
selectable. RouteGuard makes the reasoning explicit; the dispatcher decides.

---

## 7. How cargo weight changes the answer

> Illustrative example using the risk rules RouteGuard implements.

Two trucks, same road, same hour, **47 mph sustained crosswind**.

| Truck | Cargo weight | Grade | What it means |
| --- | --- | --- | --- |
| Light van load | **30,000 lb** | **Severe** | Exposed, but travel is permitted. Drive with caution; expect slow going. |
| Heavy load | **30,001 lb** | **No Travel** | Prohibited. The route is excluded from recommendation. |

One pound of cargo changes the answer, because the rule is written as
*wind 45–54 mph **and** load over 30,000 lb → No Travel*. That sharp edge is
deliberate: a threshold that drifts is a threshold nobody trusts. A dispatcher
who knows the exact line can plan around it — split the load, wait for the wind
to drop below 45 mph, or take the longer sheltered route.

A second rule catches heavier loads in less extreme wind: **35–44 mph with more
than 40,000 lb is graded Severe**, even though the same wind would only be High
for a lighter truck.

For Dana this means the 42,000 lb load and the 12,000 lb load going out on the
same afternoon can legitimately get different recommendations for the same
lane — and she can show a driver exactly why.

---

## 8. Business benefits

**More consistent decisions.** The same inputs produce the same grading every
time, regardless of who is on shift.

**Earlier visibility.** Exposure is visible before the truck rolls, not when
the driver calls in.

**Better conversations with drivers.** "Route C, because there is 40 mph wind
across the open stretch around 3 p.m." is a concrete instruction, not a vague
caution.

**Load-aware planning.** The weight on the trailer is part of the decision
rather than something a dispatcher has to remember to factor in.

**A defensible record.** Each recommendation carries its reasoning, so a
decision can be explained after the fact.

> RouteGuard does not claim to reduce accidents, delays or costs. No such
> measurement has been carried out. The benefits above are about the quality
> and consistency of the information a dispatcher works from.

---

## 9. Limitations and responsible use

RouteGuard is **decision-support software**. It applies a specific, published
set of weather-risk rules to forecast data. It is not an authority on road
safety.

It does **not** replace:

- **The driver's judgement.** Conditions on the road beat any forecast.
- **Official road restrictions and closures.** RouteGuard does not ingest
  DOT closures, chain laws, escort requirements or bridge postings.
- **Regulatory requirements**, including hours of service and permit rules.
- **Emergency weather information.** For warnings, use the National Weather
  Service or your local authority.

Also worth knowing:

- Forecasts are predictions. Accuracy degrades further out, which is why the
  horizon is capped rather than extended as far as the data provider allows.
- Weather is sampled at intervals, not continuously. A 25-mile interval can
  step over a narrow, fast-moving cell.
- Available route alternatives come from the routing provider and vary with
  traffic and time of day. Sometimes only two genuinely distinct routes exist —
  RouteGuard reports what it finds and never pads the list to reach three.
- If a forecast is unavailable for part of a route, those miles are reported as
  **unknown**. They are never shown as Low, and a route with incomplete weather
  is never described as clear.

---

## 10. Quick-start guide

No installation, no account. Open
**https://routeguard-spotter.vercel.app/** in any modern browser.

**Step 1 — Enter your origin and destination.**
Type a city and choose from the suggestions. Use the swap button to reverse the
trip.

![Trip planner](screenshots/01-trip-planner.png)

**Step 2 — Set departure, weight and checkpoint spacing.**
Times are shown in your own time zone. Enter **cargo** weight only. Choose
10-mile spacing for detail, 50-mile for a quick look.

**Step 3 — Select "Compare routes".**
Your routes appear on the map within a few seconds.

![Route comparison](screenshots/02-route-comparison.png)

**Step 4 — Read the recommendation.**
The "Why this route" panel names the winner and the reason. Click any other
route card to select it and see its own breakdown.

**Step 5 — Check the weather along the way.**
Coloured dots are checkpoints. Click one for the forecast at the time your
truck would arrive.

![Checkpoint detail](screenshots/04-checkpoint-details.png)

**Step 6 — Look ahead.**
Drag the forecast slider or press play to preview the corridor over the next
48 hours. This is a preview only — it does not change the recommendation,
which stays tied to your actual departure time.

![Weather heatmap](screenshots/03-weather-heatmap.png)

**Step 7 — Preview the drive (optional).**
The cube button runs the truck along your selected route in 3D, with play,
pause, speed and a follow camera.

![Trip simulation](screenshots/05-trip-simulation.png)

**On a phone**, the planner collapses into a panel you can pull up and down, so
the map stays usable.

![Mobile](screenshots/06-mobile-experience.png)

---

*RouteGuard was built by Ali Arshad as a technical assessment project. The
company and figures in this document are illustrative.*
