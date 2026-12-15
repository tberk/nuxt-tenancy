// What the request carried, for the tests of the test helpers.
export default defineEventHandler(async event => ({
  method: event.method,
  host: getRequestHeader(event, 'host'),
  custom: getRequestHeader(event, 'x-custom') ?? null,
  body: event.method === 'POST' ? await readRawBody(event) : null,
  tenant: getTenancy(event).tenantId,
}))
