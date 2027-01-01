//! Machines of a gym, for an AI that looks at the person's photo. The photo stays with that AI: only words and numbers come here.
use super::proposals;
use crate::{
    App,
    exercise::catalog::{Equipment, Loaded},
    gym,
    shared::{auth::Ai, fail::Fail, text},
};
use rusqlite::Transaction;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::BTreeSet;

/// What tells kinds apart that are easily mixed up. A kind that explains itself is not here.
const LOOKS: &[(&str, &str)] = &[
    ("rack", "A free barbell rests on hooks. If the bar runs on rails, it is smith"),
    ("smith", "The bar runs on fixed rails and hooks in by turning it"),
    ("flat-rack", "Bench press station with fixed uprights"),
    ("t-bar", "A holder for one end of a barbell, or a T-bar row that is loaded with plates at one end"),
    ("preacher", "Only a bench with a sloped arm pad, used with a free bar or dumbbell"),
    ("preacher-machine", "The sloped arm pad with a lever and a weight stack. Also called biceps curl machine"),
    ("cable", "Any adjustable pulley: cable tower, crossover, functional trainer, adjustable column"),
    ("lat-seat", "Seat with thigh pads under a high pulley, weight stack and cable. With plates on levers it is pulldown-machine"),
    ("row-seat", "Long low seat with a foot rest in front of a low pulley. A row with its own levers is row-machine"),
    ("leg-press", "Seated leg press with a weight stack. A sloped one loaded with plates is hack-squat"),
    (
        "hack-squat",
        "Plates on a sled that runs on a slope: the hack squat (shoulder pads, standing) and the 45 degree leg press share this kind",
    ),
    ("lying-leg-curl", "Lying face down, the pad behind the ankles"),
    ("seated-leg-curl", "Sitting, a pad on the thighs and one under the ankles, the legs pull down"),
    ("leg-extension", "Sitting, the pad in front of the ankles, the legs push up"),
    ("hip-abduction", "Sitting, pads outside the knees, the legs push apart. Many machines do both ways: propose hip-adduction too"),
    ("hip-adduction", "Sitting, pads inside the knees, the legs press together. Many machines do both ways: propose hip-abduction too"),
    ("rotary-calf", "Sitting with straight legs, the foot plate turns around the ankle"),
    ("seated-calf", "Sitting with bent knees, a pad on the thighs, usually loaded with plates"),
    ("standing-calf", "Standing under shoulder pads, the toes on a step"),
    ("delts-machine", "Sitting, pads on the outside of the upper arms lift sideways. Also called lateral raise machine"),
    ("pec-deck", "Sitting, two arms close in front of the chest. Often turned around for the rear shoulder"),
    ("chest-press", "Sitting upright, handles at chest height push forward. Flatter back and handles going up steeply: incline-press"),
    ("incline-press", "The back leans, the handles push forward and up"),
    ("shoulder-press", "Handles beside the shoulders push straight up"),
    ("supported-row", "The chest lies on a sloped pad, the arms pull up, usually with plates"),
    ("row-machine", "Sitting, a chest pad in front, levers pull back"),
    ("high-row", "Sitting, levers above and in front pull down and back"),
    ("pulldown-machine", "Sitting under levers with plates, pulling down. With a cable and a stack it is lat-seat"),
    ("dip-machine", "Sitting, handles beside the hips push down"),
    ("crunch-machine", "Sitting or lying, the upper body bends against a stack"),
    ("hip-thrust", "A belt or pad across the hips, the back against a pad, the hips push up"),
    ("ghd", "Round thigh pad and foot rollers, the body hangs out in front"),
    ("ski-erg", "Tall narrow post with a fan in a round housing, two handles on cords from the top, pulled down standing"),
    ("rower", "Low rail with a sliding seat, foot plates and one handle on a chain or cord from a fan, a water tank or a magnet"),
    (
        "back-machine",
        "Sitting, a pad behind the upper back, the back pushes it backwards against a stack. A bench where the body hangs is back-extension or ghd",
    ),
    ("back-extension", "A sloped or flat bench with a hip pad and heel holders, without weight"),
    ("dip-stand", "Tower with arm pads and dip handles, also called captain's chair"),
    ("assist-machine", "A platform for the knees or feet that pushes up during pull-ups and dips. More on the stack is easier"),
    ("wide-bar", "Long bar with bent ends for the pulldown"),
    ("v-bar", "Short V-shaped or triangle handle"),
    ("seal-bench", "A flat bench so high that the arms hang free under it while lying face down"),
    ("wrist-roller", "A short bar with a rope that a plate hangs on, sometimes fixed on a stand"),
    ("donkey-calf", "Bent forward over arm pads, a pad on the lower back or hips presses down, the toes on a step"),
    ("belt-squat", "Standing on a platform, the weight hangs from a belt around the hips"),
    ("glute-kickback", "Standing or kneeling, one foot pushes a plate or pad backwards. Without weight on a bench it is back-extension"),
    ("triceps-machine", "Sitting, the upper arms on a pad, the forearms push the handles down or forward"),
    ("decline-press", "Sitting or lying, the handles push forward and down. Handles beside the hips: dip-machine"),
    ("pullover-machine", "Sitting, the elbows push pads from above the head down to the hips"),
    ("torso-rotation", "Sitting or kneeling, the upper body or the legs turn to the side against a stack"),
];
/// Kinds from makers' catalogues that no exercise here uses yet.
const UNKNOWN: &[&str] = &[
    "multi-hip machine",
    "calf press with straight legs, loaded with plates",
    "standing or kneeling leg curl",
    "pendulum squat",
    "V-squat machine",
    "squat or deadlift machine",
    "reverse hyper",
    "neck machine",
    "shoulder rotation machine",
    "forearm or grip machine",
    "shin raise machine",
    "shrug machine",
    "upright row machine",
    "jammer or viking press",
    "cardio machines other than ski-erg and rower",
];
const MOST: usize = 20;

/// Name, title, description, properties, which of them are required, and if it only reads.
type Tool<'a> = &'a dyn Fn(&str, &str, &str, Value, Value, bool) -> Value;
pub fn tools(tool: Tool, gym: &Value, reason: &Value) -> [Value; 2] {
    let machine = json!({ "type": "object", "additionalProperties": false, "required": ["machine"], "properties": {
        "machine": { "type": "string", "description": "Kind from list_machines, for example \"leg-press\"" },
        "label": { "type": "string", "maxLength": 80, "description": "Maker and model as written on it, if readable" },
        "empty_kg": { "type": "number", "minimum": 0, "maximum": 500, "description": "Only for machines loaded with plates: their own weight without plates. Only if it is written on the machine or the person says it. In pounds: x 0.4536" },
        "ratio": { "type": "number", "minimum": 0.1, "maximum": 20, "description": "Only for machines with a stack: weight on the stack divided by weight at the hand. 2 for a 2:1 pulley. Only if it is written there, or the person measured it" },
        "unsure": { "type": "array", "items": { "type": "string", "enum": ["machine", "empty_kg", "ratio"] }, "description": "What you are not certain of. The person sees it marked" } } });
    [
        tool(
            "list_machines",
            "Machines",
            "Every kind of machine and equipment the app knows, how to recognise it, whether the gym has it, and its empty weight and pulley ratio. Use it when the person shows you a photo of a machine, and match the photo with looks_like. The photo itself is never sent to the app.",
            json!({ "gym": gym }),
            json!([]),
            true,
        ),
        tool(
            "propose_machine",
            "Propose machines for a gym",
            "Suggest that a gym has one or more machines, or correct their empty weight or pulley ratio. First call list_machines. If two kinds fit, ask the person before you propose. If no kind fits, propose nothing and say so. Never fill in a number from memory of the maker's data. Nothing changes until the person accepts it in the app.",
            json!({ "gym": gym, "machines": { "type": "array", "minItems": 1, "maxItems": MOST, "items": machine }, "doubts": { "type": "string", "maxLength": 500, "description": "What you are unsure of, in plain words, for example which other kind it could be" }, "reason": reason }),
            json!(["machines", "reason"]),
            false,
        ),
    ]
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Which {
    gym: Option<String>,
}
/// Machines belong to a gym, so there has to be one.
fn chosen(app: &App, t: &Transaction, ai: &Ai, gym: Option<&str>) -> Result<gym::Gym, Fail> {
    let g = gym::pick(t, &app.catalog, &ai.user, gym)?;
    if g.is_none() {
        return Err(Fail::invalid(
            "The person has not chosen a gym yet. Ask them which one they mean and give its id from get_overview, or ask them to add or find it in the app first",
        ));
    }
    Ok(g)
}
pub fn list(app: &App, t: &Transaction, ai: &Ai, w: &Which) -> Result<Value, Fail> {
    let g = chosen(app, t, ai, w.gym.as_deref())?;
    let has = g.equipment();
    let list: Vec<Value> = app
        .catalog
        .parts()
        .iter()
        .map(|p| {
            let mut v = Map::new();
            let mut put = |k: &str, x: Value| {
                v.insert(k.into(), x);
            };
            put("id", json!(p.id));
            put("name", json!(p.name));
            put("group", json!(p.group));
            put("here", json!(app.catalog.has(&p.id, &has)));
            if let Some((_, looks)) = LOOKS.iter().find(|(id, _)| *id == p.id) {
                put("looks_like", json!(looks));
            }
            match app.catalog.loaded(&p.id) {
                Some(Loaded::Plates) => {
                    put("loaded_with", json!("plates"));
                    put("empty_kg", json!(g.empty.get(&p.id)));
                    if let Some(range) = p.empty {
                        put("makers_print_empty_kg", json!(range));
                    }
                }
                Some(Loaded::Stack) => {
                    put("loaded_with", json!("stack"));
                    put("ratio", json!(g.ratio.get(&p.id)));
                }
                None => {}
            }
            let uses = app.catalog.offered().filter(|e| e.needs.iter().flatten().any(|n| *n == p.id));
            put("exercises", json!(uses.map(|e| &e.id).take(12).collect::<Vec<_>>()));
            Value::Object(v)
        })
        .collect();
    Ok(
        json!({ "gym": g.id, "gym_name": text::visible(&g.name), "shared_with_others": !g.private, "one_entry_per_kind": true, "machines": list, "not_known_yet": UNKNOWN }),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Asked {
    gym: Option<String>,
    machines: Vec<Machine>,
    doubts: Option<String>,
    reason: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Machine {
    machine: String,
    label: Option<String>,
    empty_kg: Option<f64>,
    ratio: Option<f64>,
    #[serde(default)]
    unsure: Vec<Unsure>,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
enum Unsure {
    Machine,
    EmptyKg,
    Ratio,
}

pub fn propose(app: &App, t: &Transaction, ai: &Ai, a: Asked) -> Result<Value, Fail> {
    if a.machines.is_empty() || a.machines.len() > MOST {
        return Err(Fail::invalid(format!("1 to {MOST} machines at once")));
    }
    let g = chosen(app, t, ai, a.gym.as_deref())?;
    let (mut changes, mut names, mut kinds) = (vec![], vec![], BTreeSet::new());
    let mut after = g.answers.clone();
    for m in &a.machines {
        let part = app.catalog.part(&m.machine).ok_or_else(|| {
            let wrong: String = m.machine.chars().take(60).collect();
            Fail::invalid(format!("The app knows no kind \"{wrong}\". See list_machines. If none fits, tell the person: they can wish for it with \"Send feedback\" in the app"))
        })?;
        if !kinds.insert(&part.id) {
            return Err(Fail::invalid(format!("{}: a gym has one entry of each kind", part.id)));
        }
        let label = m.label.as_deref().filter(|l| !l.trim().is_empty()).map(|l| text::line("The label", l, 80)).transpose()?;
        let loaded = app.catalog.loaded(&part.id);
        if m.empty_kg.is_some() && loaded != Some(Loaded::Plates) {
            return Err(Fail::invalid(format!("{}: an empty weight is only kept for machines loaded with plates", part.id)));
        }
        if m.ratio.is_some() && loaded != Some(Loaded::Stack) {
            return Err(Fail::invalid(format!("{}: a pulley ratio is only kept for machines with a stack", part.id)));
        }
        if m.empty_kg.is_some_and(|kg| !(0.0..=500.0).contains(&kg)) || m.ratio.is_some_and(|r| !(0.1..=20.0).contains(&r)) {
            return Err(Fail::invalid(format!("{}: empty_kg is 0 to 500, ratio 0.1 to 20", part.id)));
        }
        let mut change = |field: &str, from: Value, to: Value, unsure: Unsure| {
            if from != to {
                let mut c = json!({ "field": field, "key": part.id, "from": from, "to": to });
                if let Some(c) = c.as_object_mut().filter(|_| m.unsure.contains(&unsure)) {
                    c.insert("unsure".into(), json!(true));
                }
                changes.push(c);
            }
        };
        change("part", json!(g.answers.get(&part.id)), json!("here"), Unsure::Machine);
        if let Some(kg) = m.empty_kg {
            change("empty", json!(g.empty.get(&part.id)), json!(kg), Unsure::EmptyKg);
        }
        if let Some(ratio) = m.ratio {
            change("ratio", json!(g.ratio.get(&part.id)), json!(ratio), Unsure::Ratio);
        }
        after.insert(part.id.clone(), "here".into());
        names.push(label.unwrap_or_else(|| part.name.clone()));
    }
    if changes.is_empty() {
        return Err(Fail::invalid("The gym has all of this already. Nothing was proposed"));
    }
    let before = g.equipment();
    let had: BTreeSet<&str> = app.catalog.possible(&before).collect();
    let allows: Vec<&str> = app.catalog.possible(&Equipment { answers: &after }).filter(|e| !had.contains(e)).collect();
    let doubts = a.doubts.as_deref().map(|d| text::block("The doubts", d, 500)).transpose()?.filter(|d| !d.is_empty());
    let detail = json!({ "changes": changes, "doubts": doubts, "allows": allows });
    let name: String = names.join(", ").chars().take(80).collect();
    let id = proposals::create_machine(t, ai, &name, &g.id, &detail, &text::block("The reason", &a.reason, 1000)?)?;
    Ok(
        json!({ "proposal": id, "state": "open", "gym": g.id, "changes": changes, "new_exercises": allows, "note": "Waiting in the app. Nothing has changed until the person accepts it" }),
    )
}
