import type { APIRoute } from 'astro'
import { selectableSources } from '@ankai/providers'

export const prerender = false

/**
 * The sources a search can be narrowed to, read by the `archivsuche` skill.
 *
 * Served from the provider catalog rather than duplicated in the skill, so the choice
 * cannot drift from the adapters the fan-out actually queries.
 */
export const GET: APIRoute = async () => Response.json({ sources: selectableSources })
