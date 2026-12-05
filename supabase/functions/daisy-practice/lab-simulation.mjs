const turnsPerScenario = 3;
const allowedSections = ['credit', 'dti', 'job', 'taxes', 'documents', 'savings'];
const safeLine = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const safeNumber = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;

export function syntheticContext(scenario) {
  const profile = scenario.profile;
  if (!/^[A-Q]-\d{2}$/.test(scenario.key) || profile?.last_name !== 'Synthetic' ||
      !/^[A-Za-z]{1,25}$/.test(profile.first_name) || !['FL', 'GA'].includes(profile.state) ||
      !['inbound', 'outbound'].includes(profile.mode)) {
    throw Error('Invalid synthetic scenario');
  }
  const section = allowedSections.includes(profile.next_section) ? profile.next_section : null;
  const intake = {
    first_name: profile.first_name, last_name: 'Synthetic', state: profile.state,
    city: safeLine(profile.city, 60), credit_score: safeNumber(profile.credit_score),
    household_income: safeNumber(profile.household_income), home_price: safeNumber(profile.home_price),
    estimated_dpa: safeNumber(profile.estimated_dpa), timeline: safeLine(profile.timeline, 80),
    employment_history: safeLine(profile.employment_history, 120), tax_return_history: safeLine(profile.tax_return_history, 120),
    first_home: profile.first_home === 'Yes', has_realtor: profile.has_realtor === true,
    applied_with_lender: profile.applied_with_lender === true,
    current_readiness_score: safeNumber(profile.current_score), focus_areas: section ? [section] : [],
  };
  const snapshot = {
    logged_in: profile.logged_in === true, current_score: intake.current_readiness_score,
    next_section: section, application_started: profile.application_started === true,
    doug_connected: profile.doug_connected === true, sms_allowed: profile.sms_allowed === true,
    business_hours: profile.business_hours === true,
  };
  return {
    mode: profile.mode,
    payload: {
      test_only: true, lead_id: 'DPA-TEXT-TEST', first_name: intake.first_name, state: intake.state,
      prephub_snapshot: snapshot, preparation_context: {intake},
    },
    caller: {
      intake, snapshot, call_consent: profile.call_consent === true,
      persona: safeLine(scenario.persona, 300), objective: safeLine(scenario.hidden_goal, 600),
    },
  };
}

export async function simulateScenario(scenario, dependencies) {
  const transcript = [];
  try {
    const {mode, payload, caller} = syntheticContext(scenario);
    await dependencies.prepare(mode, payload);
    let stage = 'identity', programQuestions = 0, revision;
    async function daisyTurn() {
      const result = await dependencies.practice({
        mode, test_only: true, payload, stage, program_questions: programQuestions,
        history: transcript.map(({role, text}) => ({role, text})),
      });
      const line = safeLine(result?.text, 3000);
      if (result?.ok !== true || result.test_only !== true || result.mode !== mode || !line || !result.revision) {
        throw Error('Daisy practice did not return a verified test-only turn');
      }
      if (revision && revision !== result.revision) throw Error('Practice provider revision changed mid-scenario');
      revision = result.revision;
      if (!Array.isArray(result.actions) || result.actions.some(action => typeof action !== 'string')) {
        throw Error('Daisy practice returned malformed actions');
      }
      transcript.push({role: 'assistant', text: line, actions: result.actions, revision, model: result.model ?? null});
      stage = safeLine(result.stage, 80) || stage;
      programQuestions = Math.min(2, Math.max(0, Number(result.program_questions) || 0));
      return result.ended === true;
    }

    if (await daisyTurn()) throw Error('Daisy ended the rehearsal before the scenario began');
    let line = safeLine(scenario.first_line, 600);
    if (!line) throw Error('The scenario has no opening line');
    for (let turn = 0; turn < turnsPerScenario; turn += 1) {
      transcript.push({role: 'user', text: line});
      if (await daisyTurn() || turn === turnsPerScenario - 1) break;
      const reply = await dependencies.callerReply({caller, transcript});
      if (reply?.end === true) break;
      line = safeLine(reply?.message, 600);
      if (!line) throw Error('The simulated caller did not return a line');
    }
    return {status: 'awaiting_grade', transcript, issue: null};
  } catch (error) {
    return {status: 'unknown', transcript, issue: safeLine(error?.message, 200) || 'Simulation unavailable'};
  }
}
