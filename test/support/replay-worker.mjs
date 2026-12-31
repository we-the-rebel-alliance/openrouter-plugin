// Child process for the restart and dropped-reply probes. It loads a packed plugin directory and the counted
// deterministic provider double, sharing one stand-in state file and one XDG_DATA_HOME journal across restarts.
import { readFileSync, writeFileSync } from "node:fs"
import { COUNTED_METHODS, CountedStandIn } from "./counted-provider.ts"
import { registeredPacked } from "./packed-plugin.ts"
import { PROBE_INPUTS } from "./replay-inputs.ts"

const env = process.env
const packageDirectory = String(env.PACK_DIR ?? "")
const scenario = String(env.SCENARIO ?? "")
const phase = String(env.PHASE ?? "")
const statePath = String(env.STATE_PATH ?? "")
const planPath = String(env.PLAN_PATH ?? "")
const resultPath = String(env.RESULT_PATH ?? "")
const method = COUNTED_METHODS.find((entry) => entry.commit === `commit_${scenario}`)
if (method === undefined) throw new Error(`no counted method for ${scenario}`)

function record(value) {
  if (resultPath !== "") writeFileSync(resultPath, `${JSON.stringify(value, null, 2)}\n`)
}

const standIn = new CountedStandIn({ statePath })
const plugin = await registeredPacked(packageDirectory, standIn, { permission: () => undefined })
try {
  if (phase === "accept-and-exit") {
    const preview = await plugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
    const planId = String(preview.planId)
    writeFileSync(planPath, `${JSON.stringify({ planId })}\n`)
    standIn.dropReplies((_account, tool) => (tool === method.tool ? { exitCode: 73 } : undefined))
    await plugin.call(method.commit, { planId })
    throw new Error("the worker should have exited inside the accepted request")
  }
  if (phase === "complete") {
    const preview = await plugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
    const planId = String(preview.planId)
    const committed = await plugin.call(method.commit, { planId })
    writeFileSync(planPath, `${JSON.stringify({ planId, committed })}\n`)
    record({ phase, planId, committed, counts: standIn.counts("work", method.tool) })
  } else if (phase === "replay-after-crash") {
    const saved = JSON.parse(readFileSync(planPath, "utf8"))
    const planId = String(saved.planId)
    let replayCode = ""
    let replayMessage = ""
    try {
      await plugin.call(method.commit, { planId })
    } catch (error) {
      replayCode = String(error?.code ?? error?.data?.code ?? "")
      replayMessage = error instanceof Error ? error.message : String(error)
    }
    const existing = standIn.objects("work", method.tool)[0]
    const lookup = existing === undefined ? undefined : standIn.lookup("work", method, method.lookupInput(existing))
    const read = existing === undefined ? undefined : standIn.run("work", method.lookup, method.lookupInput(existing))
    const beforeNew = standIn.counts("work", method.tool)
    const preview = await plugin.call(method.plan, { account: "work", ...PROBE_INPUTS[method.plan] })
    const newPlanId = String(preview.planId)
    const fresh = await plugin.call(method.commit, { planId: newPlanId })
    record({
      phase,
      planId,
      replayCode,
      replayMessage,
      existing,
      lookup,
      read,
      beforeNew,
      newPlanId,
      fresh,
      afterNew: standIn.counts("work", method.tool),
      state: standIn.state(),
    })
  } else if (phase === "replay-complete") {
    const saved = JSON.parse(readFileSync(planPath, "utf8"))
    const planId = String(saved.planId)
    const before = standIn.counts("work", method.tool)
    const replayed = await plugin.call(method.commit, { planId })
    record({
      phase,
      planId,
      committed: saved.committed,
      replayed,
      before,
      after: standIn.counts("work", method.tool),
      state: standIn.state(),
    })
  } else {
    throw new Error(`unknown replay worker phase ${phase}`)
  }
} finally {
  await plugin.dispose()
}
