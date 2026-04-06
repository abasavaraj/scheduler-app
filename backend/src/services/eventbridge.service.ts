import {
  EventBridgeClient,
  PutRuleCommand,
  PutTargetsCommand,
  DeleteRuleCommand,
  RemoveTargetsCommand,
  EnableRuleCommand,
  DisableRuleCommand,
} from '@aws-sdk/client-eventbridge';

const isLocal = process.env.IS_LOCAL === 'true';

const ebClient = new EventBridgeClient(
  isLocal
    ? {
        // In local mode we skip actual EventBridge calls
        region: process.env.AWS_REGION ?? 'us-east-1',
      }
    : { region: process.env.AWS_REGION ?? 'us-east-1' }
);

const EXECUTOR_FUNCTION_ARN = process.env.EXECUTOR_FUNCTION_ARN ?? '';

// Standard tags applied to every EventBridge rule created by this app.
// STAGE is injected by SAM via template.yaml Globals.
const RULE_TAGS = [
  { Key: 'Project',     Value: 'scheduler-app' },
  { Key: 'ManagedBy',   Value: 'scheduler-app' },
  { Key: 'Environment', Value: process.env.STAGE ?? 'dev' },
];

/**
 * Create or update an EventBridge scheduled rule and tag it with standard
 * project/environment tags plus scheduler-specific identifiers.
 * Returns the rule name.
 */
export async function upsertEventBridgeRule(
  schedulerId: string,
  schedulerName: string,
  ruleName: string,
  cronExpression: string,
  enabled: boolean
): Promise<string> {
  if (isLocal) {
    console.log(
      `[LOCAL] Would upsert EventBridge rule: ${ruleName} cron=${cronExpression} enabled=${enabled}`
    );
    return ruleName;
  }

  // Create / update rule.
  // Tags are set on every call — idempotent for updates, applied on creation.
  await ebClient.send(
    new PutRuleCommand({
      Name: ruleName,
      ScheduleExpression: cronExpression,
      State: enabled ? 'ENABLED' : 'DISABLED',
      Description: `scheduler-app | ${schedulerName} (${schedulerId})`,
      Tags: [
        ...RULE_TAGS,
        { Key: 'SchedulerId',   Value: schedulerId },
        { Key: 'SchedulerName', Value: schedulerName },
      ],
    })
  );

  // Attach the executor Lambda as a target
  await ebClient.send(
    new PutTargetsCommand({
      Rule: ruleName,
      Targets: [
        {
          Id: 'SchedulerExecutor',
          Arn: EXECUTOR_FUNCTION_ARN,
          Input: JSON.stringify({ schedulerId }),
        },
      ],
    })
  );

  return ruleName;
}

/** Delete an EventBridge rule and remove its targets. */
export async function deleteEventBridgeRule(ruleName: string): Promise<void> {
  if (isLocal) {
    console.log(`[LOCAL] Would delete EventBridge rule: ${ruleName}`);
    return;
  }

  try {
    await ebClient.send(
      new RemoveTargetsCommand({ Rule: ruleName, Ids: ['SchedulerExecutor'] })
    );
  } catch {
    // Ignore if targets don't exist
  }

  try {
    await ebClient.send(new DeleteRuleCommand({ Name: ruleName }));
  } catch {
    // Ignore if rule doesn't exist
  }
}

/** Enable or disable an existing EventBridge rule. */
export async function setRuleEnabled(
  ruleName: string,
  enabled: boolean
): Promise<void> {
  if (isLocal) {
    console.log(
      `[LOCAL] Would ${enabled ? 'enable' : 'disable'} EventBridge rule: ${ruleName}`
    );
    return;
  }

  if (enabled) {
    await ebClient.send(new EnableRuleCommand({ Name: ruleName }));
  } else {
    await ebClient.send(new DisableRuleCommand({ Name: ruleName }));
  }
}

/** Generate a deterministic EventBridge rule name from scheduler ID. */
export function buildRuleName(schedulerId: string): string {
  return `scheduler-${schedulerId}`;
}
