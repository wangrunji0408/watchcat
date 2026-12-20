/**
 * Dashboard aggregation for the WatchCat panel.
 *
 * The readers already attach a per-day, per-model usage breakdown to every
 * session summary. This module folds those rows across all listed sessions into
 * the series the client renders, mirroring WatchCat's stats endpoint:
 * daily-by-model cost/tokens, model totals, per-day activity, and per-workspace
 * daily cost/tokens. It only reads the summaries it is given.
 */

import { projectLabel } from './shared.js'

/**
 * Fold one session's daily rows into the running aggregates.
 * @param session - one catalog summary.
 * @param aggregates - the mutable aggregate maps.
 */
function addSession(session, aggregates) {
  const { dailyByModel, byModel, activity, projectByDay, unknownModels, sessionDays } = aggregates
  const project = typeof session.project === 'string' ? session.project : ''
  const projectName = projectLabel(project)
  const sessionKey = session.file || session.id || `${session.source}:${project}`
  const rows = Array.isArray(session.daily) ? session.daily : []

  for (const row of rows) {
    if (row === null || typeof row !== 'object'
      || typeof row.date !== 'string' || row.date === '') continue
    const model = typeof row.model === 'string' ? row.model : ''
    const priced = row.usd !== null && row.usd !== undefined
    const usd = priced ? Number(row.usd) || 0 : 0
    const tokenUsage = Number(row.tokenUsage) || 0
    const totalTokens = Number(row.totalTokens) || 0
    const requests = Number(row.requests) || 0
    if (!priced && model !== '') unknownModels.add(model)

    let byDate = dailyByModel.get(row.date)
    if (byDate === undefined) {
      byDate = new Map()
      dailyByModel.set(row.date, byDate)
    }
    const day = byDate.get(model)
    if (day === undefined) {
      byDate.set(model, { date: row.date, model, usd, tokenUsage, totalTokens, requests, priced })
    } else {
      day.usd += usd
      day.tokenUsage += tokenUsage
      day.totalTokens += totalTokens
      day.requests += requests
      if (priced) day.priced = true
    }

    const totals = byModel.get(model)
    if (totals === undefined) {
      byModel.set(model, { model, usd, tokenUsage, totalTokens, requests, priced })
    } else {
      totals.usd += usd
      totals.tokenUsage += tokenUsage
      totals.totalTokens += totalTokens
      totals.requests += requests
      if (priced) totals.priced = true
    }

    const projectKey = `${row.date}\0${project}`
    const projectDay = projectByDay.get(projectKey)
    if (projectDay === undefined) {
      projectByDay.set(projectKey, {
        date: row.date, project, name: projectName, usd, tokenUsage,
      })
    } else {
      projectDay.usd += usd
      projectDay.tokenUsage += tokenUsage
    }

    const dayActivity = activity.get(row.date)
    if (dayActivity === undefined) activity.set(row.date, { date: row.date, requests })
    else dayActivity.requests += requests

    let daySessions = sessionDays.get(row.date)
    if (daySessions === undefined) {
      daySessions = new Set()
      sessionDays.set(row.date, daySessions)
    }
    daySessions.add(sessionKey)
  }
}

/**
 * Aggregate every listed session into dashboard series.
 * @param sessions - the catalog summaries, with their daily rows.
 * @returns { daily, models, activity, projectDaily, unknownModels, ... }.
 */
export function statsFromSessions(sessions) {
  const aggregates = {
    dailyByModel: new Map(),
    byModel: new Map(),
    activity: new Map(),
    projectByDay: new Map(),
    unknownModels: new Set(),
    sessionDays: new Map(),
  }
  for (const session of sessions) addSession(session, aggregates)

  const daily = []
  for (const byDate of aggregates.dailyByModel.values()) daily.push(...byDate.values())
  daily.sort((left, right) =>
    left.date.localeCompare(right.date) || right.usd - left.usd)

  const models = [...aggregates.byModel.values()]
    .sort((left, right) => right.usd - left.usd || right.tokenUsage - left.tokenUsage)

  const activity = [...aggregates.activity.values()]
    .map(row => ({
      date: row.date,
      requests: row.requests,
      sessions: aggregates.sessionDays.get(row.date)?.size ?? 0,
    }))
    .sort((left, right) => left.date.localeCompare(right.date))

  const projectDaily = [...aggregates.projectByDay.values()]
    .sort((left, right) => left.date.localeCompare(right.date))

  return {
    daily,
    models,
    activity,
    projectDaily,
    unknownModels: [...aggregates.unknownModels].sort(),
    sessionCount: sessions.length,
    generatedAt: new Date().toISOString(),
  }
}
