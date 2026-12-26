import type { Letter } from './archive/DecisionDesk'

// Fictional Atlas checkout release. This decision never reads or writes the Inbox.
export type Choice = 'hold' | 'pilot' | 'launch'
export type FlowState = { record: Letter } & (
  | { stage: 'select'; choice: Choice | null }
  | { stage: 'review' | 'confirmed'; choice: Choice }
)
export type FlowAction =
  | { type: 'choose'; choice: Choice }
  | { type: 'review' }
  | { type: 'edit' }
  | { type: 'confirm'; choice: Choice }
  | { type: 'reset' }

type Branch = {
  title: string
  description: string
  exposure: number
  outcome: string
  next: string[]
}

export const metrics = [
  { label: 'Conversion', value: '+3.2 pp', detail: 'In the trial, 68.4% of visitors completed checkout, up from 65.2% in the control group.' },
  { label: 'Reliability', value: '99.96%', detail: 'Successful requests cleared the 99.95% target over the last 24 hours, with little margin.' },
  { label: 'Support', value: '+18%', detail: 'The trial generated 59 support requests per 10,000 orders, up from 50. Most new questions concern saved cards.' },
]

export const options: Record<Choice, Branch> = {
  hold: {
    title: 'Hold', exposure: 0,
    description: 'Keep the current checkout for everyone.',
    outcome: 'Atlas stays off while the team investigates saved cards.',
    next: ['Review saved-card questions', 'Test revised copy', 'Repeat the trial'],
  },
  pilot: {
    title: 'Pilot', exposure: 10,
    description: 'Release to 10% of visitors for 24 hours.',
    outcome: 'One in ten visitors gets Atlas. The team checks reliability and support before expanding.',
    next: ['Route 10% to Atlas', 'Monitor support and errors', 'Review after 24 hours'],
  },
  launch: {
    title: 'Launch', exposure: 100,
    description: 'Switch everyone to Atlas today.',
    outcome: 'Everyone gets Atlas. Support takes on the higher volume of saved-card questions.',
    next: ['Route all traffic to Atlas', 'Staff support coverage', 'Watch the rollback threshold'],
  },
}

export const atlasId = 'atlas-checkout'
const revision = 'example-atlas-v1'
type Submission = Pick<Letter, 'id' | 'revision'> & { answer: string }

// Mirror the decision API's read model and explicit submission payload. This
// adapter is pure so React can replay a reducer without repeating side effects.
export const flowApi = {
  read(): Letter {
    return {
      id: atlasId, revision, status: 'pending', createdAt: '2026-01-02T12:00:00Z',
      asker: 'Atlas.Release', kind: 'choice', title: 'How should Atlas checkout roll out?',
      context: 'Choose how much traffic reaches Atlas checkout after the trial.',
      options: Object.values(options).map(branch => branch.title),
      evidence: {
        metrics: metrics.map(({label,value}) => ({label,value})),
        chart: Object.values(options).map(({title,exposure}) => ({ label: title + ' (%)', value: exposure })),
      },
    }
  },
  confirm(record: Letter, submission: Submission): Letter | null {
    if (record.id !== atlasId || record.revision !== revision || record.status !== 'pending'
      || submission.id !== record.id || submission.revision !== record.revision
      || !record.options?.includes(submission.answer)
      || !Object.values(options).some(branch => branch.title === submission.answer)) return null
    return { ...record, status: 'resolved', answer: submission.answer, revision: revision + '-answered' }
  },
}

const fresh = (): FlowState => ({ stage: 'select', choice: null, record: flowApi.read() })
export const initialFlow = fresh()

/** Only the reviewed choice can reach confirmation. A confirmed run is read-only until reset. */
export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  switch (action.type) {
    case 'reset':
      return fresh()
    case 'choose':
      return state.stage === 'select' && Object.hasOwn(options, action.choice)
        ? { ...state, stage: 'select', choice: action.choice } : state
    case 'review':
      return state.stage === 'select' && state.choice
        ? { ...state, stage: 'review', choice: state.choice } : state
    case 'edit':
      return state.stage === 'review' ? { ...state, stage: 'select', choice: state.choice } : state
    case 'confirm': {
      if (state.stage !== 'review' || state.choice !== action.choice) return state
      const { id, revision } = state.record
      const record = flowApi.confirm(state.record, { id, revision, answer: options[state.choice].title })
      return record ? { stage: 'confirmed', choice: state.choice, record } : state
    }
    default:
      return state
  }
}
