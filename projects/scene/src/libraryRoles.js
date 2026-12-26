// Persisted workers must keep their review safeguards across catalog edits.
export function reviewer(worker) {
  return worker?.role === 'PR reviewer' || worker?.template === 'pr-reviewer' || worker?.template === 'contract-review'
}
