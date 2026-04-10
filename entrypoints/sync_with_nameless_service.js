// For [Jira ticket #]
// The logic for determining which Paddle subscriptionIds to cancel is something like:
//
// SELECT subscriptionId,customerId FROM PaddleSandboxSubscriptionsApi
// WHERE status IN active,paused,trialing,past_due
// AND created_at < [special date]
// AND productIds INCLUDES(?) [productId of interest]
// WHERE customerId NOT IN
//   (SELECT [otherId] from ListProvidedByNamelessService
//   JOIN OtherNamelessServiceBillingApi
//   ON OtherNamelessServiceBillingApi.customerId = ListProvidedByNamelessServive.otherId)

import prettyMs from "pretty-ms";

const entrypointJiraRef = "[ticket #]";
const startTime = new Date();

import {
    PERSISTENCE_FILE_NAMES,
    NAMELESS_SERVICE_CSV_DUMPS,
    SYNC_PARAMETERS, RUN_PARAMETERS
} from "../config.sample.js";
import {getSomethingFromCsv} from "../impls/other_nameless_service/from_csv_dump.js";
import {
    appendResultsToFile, thingDeletionLoop,
    isDryRun,
    loadFromDataFileAndParse,
    writeResultsToFile
} from "../impls/common/helpers.js";
import {createLogger} from "../interfaces/logger_factory.js";
import NamelessServer from "../interfaces/nameless_server.js";
import PaddleApi from "../interfaces/paddle.js";

const log = createLogger('NamelessServiceSyncer');

if (!SYNC_PARAMETERS.skipPaddleSubscriptionCancellation) { // TODO: Stuff this logic into another entrypoint
    log.info(`Beginning task described in ${entrypointJiraRef} of canceling all active subscriptionIds in Paddle Sandbox having [productId of interest] created prior to cutoff time of ${SYNC_PARAMETERS.cutoffDateIso8601} that do not exist in the provided list named '${NAMELESS_SERVICE_CSV_DUMPS.dump}'...`);

    log.info("Getting Paddle Sandbox customer data...");
    const eligiblePaddleSubscriptions = await PaddleApi.getAndSaveAllActiveSubscriptionsInPaddle(PERSISTENCE_FILE_NAMES.persistenceFile1, SYNC_PARAMETERS.productId, SYNC_PARAMETERS.cutoffDateIso8601);
    if (!eligiblePaddleSubscriptions) {
        log.error(`An issue was encountered while attempting to get Paddle Sandbox customer subscriptions, see logs.`);
        process.exit(1);
    }
    log.info(`Found ${eligiblePaddleSubscriptions.length} subscriptions in Paddle Sandbox meeting the time window and product criteria.`);

    log.info("Loading [nameless service] customer [otherIds] from file provided by [other nameless service]...")
    const namelessServiceCustomerIds = getSomethingFromCsv(NAMELESS_SERVICE_CSV_DUMPS.dump);
    if (!namelessServiceCustomerIds) {
        log.error(`An issue was encountered while attempting to get [nameless service] customer data, see logs.`);
        process.exit(1);
    }
    log.info(`Got ${namelessServiceCustomerIds.size} known customer [ids] from [nameless service]-provided file.`);

    log.info(`Getting customerIds for the ${namelessServiceCustomerIds.size} [otherIds] found from [nameless service] via [other nameless service] server...`);
    const knownNamelessServiceCustomerIds =  await NamelessServer.translateIdsFromFile(namelessServiceCustomerIds, PERSISTENCE_FILE_NAMES.idTranslationMap);
    if (!knownNamelessServiceCustomerIds) {
        log.error(`An issue was encountered while attempting to get customerIds from [nameless service], see logs.`);
        process.exit(1);
    }
    if (knownNamelessServiceCustomerIds.size !== namelessServiceCustomerIds.size) {
        log.warn(`Only found customerIds for ${knownNamelessServiceCustomerIds.size} of the ${namelessServiceCustomerIds.size} otherIds.  This is fine, we'll still proceed.`);
    }
    log.info(`Got list of ${knownNamelessServiceCustomerIds.size} customerIds from [otherIds] via [other nameless service] Server.`);

    log.info(`Aggregating subscriptionIds by customerId...`);
    const aggregatedByCustomer = PaddleApi.aggregateSubscriptionIdsByCustomerId(eligiblePaddleSubscriptions);
    if (!aggregatedByCustomer) {
        log.error(`An issue was encountered while attempting to aggregate subscriptions by customerId, see logs.`);
        process.exit(1);
    }
    const subscriptionIdCount = Object.keys(aggregatedByCustomer).reduce((subIdCount, customerId) => subIdCount + aggregatedByCustomer[customerId].size, 0);
    log.info(`Aggregation complete, found ${subscriptionIdCount} subscriptionIds across ${Object.keys(aggregatedByCustomer).length} customerIds.`);

    log.info('Determining which subscriptionIds belong to customers not in [nameless service] and therefore should be canceled...');
    const subscriptionIdsToCancel = new Set();
    for (const customerId of Object.keys(aggregatedByCustomer)) {
        const subscriptionIds = aggregatedByCustomer[customerId];
        if (!knownNamelessServiceCustomerIds.has(customerId)) {
            for (const subscriptionId of subscriptionIds) {
                log.trace(`Adding subscriptionId ${subscriptionId} to cancellation list because [nameless service] is not aware of customer ${customerId}.`)
                subscriptionIdsToCancel.add(subscriptionId);
            }
        } else {
            log.debug(`Not adding the ${subscriptionIds.size} subscriptionId(s) associated with customerId '${customerId}' to cancellation list because [nameless service] is aware of that customer.`)
        }
    }
    log.info(`Found ${subscriptionIdsToCancel.size} subscriptionIds to cancel.  Writing to ${PERSISTENCE_FILE_NAMES.resultsFile2}`);
    if (!writeResultsToFile(PERSISTENCE_FILE_NAMES.resultsFile2, subscriptionIdsToCancel)) {
        log.warn(`Could not write subscriptionIds to cancel to ${PERSISTENCE_FILE_NAMES.resultsFile2}.  Continuing anyway.`)
    }

    let subscriptionsPreviouslyCanceledMaybe = loadFromDataFileAndParse(PERSISTENCE_FILE_NAMES.persistenceFile3);
    let subscriptionsPreviouslyCanceledSet = new Set();
    if (!subscriptionsPreviouslyCanceledMaybe) {
        log.info(`Could not load subscriptions that were previously canceled from ${PERSISTENCE_FILE_NAMES.persistenceFile3}.  It might just not exist so it's fine, continuing anyway.`);
    } else {

        subscriptionsPreviouslyCanceledSet = new Set(subscriptionsPreviouslyCanceledMaybe);
        log.info(`Loaded ${subscriptionsPreviouslyCanceledSet.size} subscriptions that were previously canceled from ${PERSISTENCE_FILE_NAMES.persistenceFile3}.`);
    }

    const reducedSubscriptionsToCancelFinal = new Set([...subscriptionIdsToCancel].filter(subId => !subscriptionsPreviouslyCanceledSet.has(subId)));

    if (!writeResultsToFile(PERSISTENCE_FILE_NAMES.resultsFile3, reducedSubscriptionsToCancelFinal)) {
        log.warn(`Could not write final list of subscriptions to cancel to ${PERSISTENCE_FILE_NAMES.resultsFile3}.  Continuing anyway.`)
    } else {
        log.info(`Final list of the ${reducedSubscriptionsToCancelFinal.size} subscriptions to cancel can be found in '${PERSISTENCE_FILE_NAMES.resultsFile3}'`);
    }

    const successfullyCanceledSubscriptionIds = [];
    for (const subscriptionIdToCancel of reducedSubscriptionsToCancelFinal) {
        const cancelResult = await PaddleApi.cancelSubscription(subscriptionIdToCancel);
        if (!cancelResult) {
            log.warn(`Unexpected error encountered while performing cancellations, bailing out of cancellation loop out of caution.`,)
            break;
        }
        successfullyCanceledSubscriptionIds.push(subscriptionIdToCancel);
    }

    const numSuccessfulCancellations = successfullyCanceledSubscriptionIds.length;
    const allCanceledSuccessfully = (numSuccessfulCancellations === subscriptionIdsToCancel.size);

    if (numSuccessfulCancellations === 0) {
        log.warn('Something must have messed up bad, not a single subscription was successfully canceled, check the console output and fix.');
    } else if (!allCanceledSuccessfully) {
        log.warn(`${numSuccessfulCancellations} subscriptions out of ${subscriptionIdsToCancel.size} were cancelled successfully.  See earlier console output for details on those that were not successful.`);
    } else {
        log.info(`All ${subscriptionIdsToCancel.size} subscriptions canceled successfully.${isDryRun() ? "..is what we'd be saying if this wasn't dry run mode." : ''}`);
    }

    if (!isDryRun() && appendResultsToFile(PERSISTENCE_FILE_NAMES.persistenceFile3, successfullyCanceledSubscriptionIds)) {
        log.info(`Successfully canceled subscriptionIds recorded to ${PERSISTENCE_FILE_NAMES.persistenceFile3} successfully.  Great success!`);
    } else {
        if (!isDryRun()) {
            log.warn(`Could not write successfully canceled subscriptionIds to ${PERSISTENCE_FILE_NAMES.persistenceFile3}.` + allCanceledSuccessfully ? "" : `  Since some did not succeed, it is recommended you manually copy/paste the following into that file (append, don't overwrite):\n${successfullyCanceledSubscriptionIds.join("\n")}`);
        }
    }

    log.info(`Completed in Paddle Sandbox subscription cancellation in ${prettyMs(Date.now() - startTime)}.`);
} else {
    log.info(`Skipping Paddle cancellation part per config parameter.`);
}

log.info('Proceeding to [other nameless service] Server [thing queue] cleanup.');

const secondsBetweenRounds = 60;
let totalNumberOfThingsDeleted = 0;
const maxThingsDeletedSanityCheck = 1000

function logThingDeletionLoopCompletion(startTime) {
    log.info(`[thing] deletion loop completed in ${prettyMs(Date.now() - startTime)}.`);
}

async function deletionLooper(round, startTime) {
    const thingsInBadState = await NamelessServer.getThingsStuckOnSomeUpdate();
    if (!thingsInBadState) {
        log.warn(`[thing] DELETION ROUND ${round}:: Couldn't get list of [things], cannot continue (this might just be normal when there's no more to get, in which case we've successfully deleted all the bad [thing], well done).`);
        logThingDeletionLoopCompletion(startTime);
        return;
    }

    if (thingsInBadState.length === 0) {
        log.info(`[thing] DELETION ROUND ${round}:: No more [things in bad state] found, must be done.`);
        logThingDeletionLoopCompletion(startTime);
        return;
    }

    log.info(`[thing] DELETION ROUND ${round}:: Found ${thingsInBadState.length} [things in bad state] to clean up.`);

    const numThingsDeleted = await thingDeletionLoop(thingsInBadState, round);

    totalNumberOfThingsDeleted += numThingsDeleted;
    if (numThingsDeleted !== thingsInBadState.length) {
        log.warn(`[thing] DELETION ROUND ${round}:: Only deleted ${numThingsDeleted} of ${thingsInBadState.length} [things], so something went wrong. Breaking out of deletion loop.`);
        return;
    }

    if (isDryRun()) {
        log.info(`Dry run [thing] deletion simulation complete. None of the ${thingsInBadState.length} [things] that would have been deleted in non-dry-run mode were actually deleted.`);
        logThingDeletionLoopCompletion(startTime);
        return;
    }

    if (totalNumberOfThingsDeleted > maxThingsDeletedSanityCheck) {
        log.warn(`Forcefully exiting after ${totalNumberOfThingsDeleted} [things] were deleted, run again manually if you still want to delete more.`);
        logThingDeletionLoopCompletion(startTime);
        return;
    }

    log.info(`[thing] DELETION ROUND ${round}:: ${numThingsDeleted} [things] were deleted in round ${round}, ${totalNumberOfThingsDeleted} total [things] deleted so far.`);

    if (round >= 1 && RUN_PARAMETERS.oneRoundMax) {
        // Delete this after confirming everything looks good after initial test run
        log.info('Forcefully exiting after round 1 to allow for manual inspection.');
        logThingDeletionLoopCompletion(startTime);
        return;
    }

    // Wait N seconds (to allow for processing) and run again to see if there's more [things] to clean up
    log.info(`Scheduling round ${round + 1} to run in ${secondsBetweenRounds} seconds.  Manually exit Node process to cancel.`)
    setTimeout(() => deletionLooper(round + 1, startTime), secondsBetweenRounds * 1000);
}

// CYA be extra clear about what we're about to do
log.info(`
Beginning [thing] queue cleanup. Cleanup will occur in a series of rounds executed in a loop.
Each round consists of the following steps:
    1.) Get a list of [things in bad state] from the [nameless service] database matching the parameters specific to this entrypoint's goals (see ${entrypointJiraRef}).
    2.) If step 1 results in no [things], exit the loop. Otherwise...
    3.) Call the 'DELETE /api/thing/{thingUid}' for each [thing] found in step 1 and record the successfully deleted [thing] UIDs in ${PERSISTENCE_FILE_NAMES.resultsFile4}.
    4.) Check if the total number of [thing] deleted so far exceeds the safety threshold of ${maxThingsDeletedSanityCheck}. If it does, exit the loop. In this case, you can manually run this entrypoint again and increase the threshold at your discretion.  Otherwise...
    5.) Wait ${secondsBetweenRounds} seconds to allow the [nameless service] to process the newly-unblocked [things], which may or may not result in a new set of [things] being returned by the query in step 1.  Finally...
    6.) Repeat the above steps as round N+1.`);

await deletionLooper(1, new Date());
