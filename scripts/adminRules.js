// Input check for the AI review proxy, shared by the dev server (scripts/adminPlugin.js) and the
// live Vercel function (api/admin/review.js), so both forward the same.

// Only these three shapes are forwarded to the review-guesses edge function.
export function reviewBody(b) {
  if (!b || typeof b !== 'object') return null
  if (b.action === 'list' || b.action === 'run') return { action: b.action }
  if (b.action === 'decide' && Number.isSafeInteger(b.id) && b.id > 0 && ['approved', 'rejected'].includes(b.status)) {
    return { action: 'decide', id: b.id, status: b.status }
  }
  return null
}
