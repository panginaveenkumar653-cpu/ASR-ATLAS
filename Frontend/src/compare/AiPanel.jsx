import StatusBadge from '../components/StatusBadge.jsx'
import Value, { DateValue, Details } from '../components/Value.jsx'
import { AI_RESULTS, failureMessage } from './words.js'

// The AI may not state progress as a percentage. If such text gets through, it is hidden.
export function AiText({ children }) {
  const text = Array.isArray(children) ? children.join('; ') : children
  if (typeof text === 'number' || /\d\s*(%|per\s?cent)/i.test(text ?? '')) {
    return <span className="missing">Hidden: the AI gave a percentage, which is not allowed</span>
  }
  return <Value>{text}</Value>
}

const mismatch = (value) => {
  if (value === true) return <StatusBadge tone="warning">Yes, check the quantities</StatusBadge>
  if (value === false) return 'None noticed'
  return <AiText>{value}</AiText>
}

export default function AiPanel({ comparison }) {
  const { state, ai, failure } = comparison
  return (
    <section className="card" aria-labelledby="ai-title">
      <h3 id="ai-title">What the AI says</h3>
      {state === 'pending' && <p><StatusBadge>Waiting for the AI check</StatusBadge></p>}
      {state === 'retrying' && (
        <>
          <p><StatusBadge tone="warning">AI check is being tried again</StatusBadge></p>
          <p>{failureMessage(failure?.code)} Next try: <DateValue value={failure?.nextTryAt} /></p>
        </>
      )}
      {state === 'failed' && (
        <>
          <p><StatusBadge tone="warning">AI check failed</StatusBadge></p>
          <p>{failureMessage(failure?.code)} The photos and the report are safe. An engineer can still decide by looking at the photos.</p>
          <p>Last tried: <DateValue value={failure?.lastTriedAt} /></p>
        </>
      )}
      {state === 'done' && (
        <>
          <p><StatusBadge tone={ai.result === 'possible_damage' ? 'warning' : 'neutral'}>{AI_RESULTS[ai.result]}</StatusBadge></p>
          <Details items={[
            ['Part of the work', <AiText>{ai.component}</AiText>],
            ['What is visible', <AiText>{ai.visible_evidence}</AiText>],
            ['Where in the photo', <AiText>{ai.region}</AiText>],
            ['What cannot be seen', <AiText>{ai.not_visible}</AiText>],
            ['How unsure', <AiText>{ai.uncertainty}</AiText>],
            ['Reason', <AiText>{ai.reason}</AiText>],
            ['Mismatch with reported quantities', mismatch(ai.quantity_mismatch)],
            ['Model', <Value>{ai.model}</Value>],
            ['Version', <Value>{ai.version}</Value>],
            ['Checked on', <DateValue value={ai.time} />],
          ]} />
        </>
      )}
      <p><small>The AI only gives advice. It never changes progress or payment.</small></p>
    </section>
  )
}
