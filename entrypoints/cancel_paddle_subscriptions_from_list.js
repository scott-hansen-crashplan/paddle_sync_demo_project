// Use this if you just want to cancel subscriptions from a list of subscriptionIds, ie from an earlier query.  List can
// be just a plain text file with one subscriptionId per line (no label), or a csv with subscriptionId as one of the columns (headers required).
// Use filename from config's `INPUT_FILE_NAMES.paddleSubscriptionsToCancel` value, ie 'input_files/subscriptions_to_cancel.txt'.

import {createLogger} from "../interfaces/logger_factory.js";
import {INPUT_FILE_NAMES, PERSISTENCE_FILE_NAMES} from "../config.sample.js";
import {
    appendResultsToFile,
    doesFileExist,
    isDryRun,
    loadFromDataFileAndParse,
    writeResultsToFile
} from "../impls/common/helpers.js";
import Paddle from "../interfaces/paddle.js";
import prettyMs from "pretty-ms";

const startTime = new Date();
const log = createLogger('CancelSubsFromList');

log.info('Beginning task of canceling Paddle subscriptions from list...');

const inputSubListFile = INPUT_FILE_NAMES.paddleSubscriptionsToCancel;
log.debug(`Loading list of subscriptionIds from file at ${inputSubListFile}.`)

let toCancelList = loadFromDataFileAndParse(inputSubListFile);
if (!toCancelList) {
    log.error(`Error loading list of subscriptionIds from file at ${inputSubListFile}, aborting.`);
    process.exit(1);
} else {
    log.info(`Loaded ${toCancelList.length} subscriptionIds from file at ${inputSubListFile}.`);
}

// Normalize list to be just subId strings, not objects (ie if it was a csv)
if (toCancelList.length > 0 && typeof toCancelList[0] !== "string") {
    toCancelList = toCancelList.map((sub) => sub.subscription_id);
}

const toCancelSet = new Set(toCancelList);
let finalToCancelSet = new Set();

const alreadyDoneFile = PERSISTENCE_FILE_NAMES.otherFile2;
if (!isDryRun() && doesFileExist(alreadyDoneFile)) {
    log.info(`Checking for previously canceled subscriptions...`);
    const alreadyCanceledSubscriptionIds = loadFromDataFileAndParse(alreadyDoneFile);
    if (!alreadyCanceledSubscriptionIds) {
        log.warn(`Could not load list of canceled subscriptions from ${alreadyDoneFile}.  Check contents of ${alreadyDoneFile} and try again.`);
        process.exit(1);
    }
    if ((alreadyCanceledSubscriptionIds.length > 0) && (typeof alreadyCanceledSubscriptionIds[0] !== 'string')) {
        log.warn(`Unexpected format found in ${alreadyDoneFile}.  Check its contents and try again.`);
        process.exit(1);
    }
    const alreadyCanceledSet = new Set(alreadyCanceledSubscriptionIds);

    for (let subId of toCancelSet) {
        if (!alreadyCanceledSet.has(subId)) {
            log.trace(`Adding subscriptionId ${subId} to to-cancel list since it's not in the already-canceled list.`);
            finalToCancelSet.add(subId);
        } else {
            log.debug(`Not adding subscriptionId ${subId} to to-cancel list because it's in the already-done list.`);
        }
    }

    if (finalToCancelSet.size !== toCancelSet.size) {
        log.info(`Removed ${toCancelSet.size - finalToCancelSet.size} subscriptionIds from to-cancel list since they're in the already-canceled list.`);
    }
} else {
    finalToCancelSet = toCancelSet;
}

const writeResultsImmediately = !isDryRun();

log.info(`Beginning cancellation of ${finalToCancelSet.size} subscriptions...`);
const canceledSubscriptionIds = [];
let progress = 0;
for (const subId of finalToCancelSet) {
    if (await Paddle.cancelSubscription(subId)) {
        canceledSubscriptionIds.push(subId);
        if (writeResultsImmediately && !appendResultsToFile(alreadyDoneFile, [subId])) {
            log.warn(`Could not add ${subId} to ${alreadyDoneFile}, recommend adding manually.`)
        }
    } else {
        // Note that errors due to canceling an already-canceled subscription are already ignored in the `cancelSubscription()`
        // method, so this means something actually went wrong.
        log.warn(`Error canceling subscription ${subId}, aborting cancellation loop out of caution.`);
        break;
    }
    if ((++progress % 10) === 0) {
        log.info(`Periodic update:  ${progress} out of ${finalToCancelSet.size} total subscription cancellation requests completed.`);
    }
}

if (!writeResultsImmediately && !writeResultsToFile(alreadyDoneFile, canceledSubscriptionIds)) {
    log.warn(`Could not write list of canceled subscriptions to ${alreadyDoneFile}.  Here they are for reference:\n\t${canceledSubscriptionIds.join("\n\t")}`);
}
log.info(`List of successfully canceled subscriptionIds written to ${alreadyDoneFile}.`); // Probably

const timeMsg = `After ${prettyMs(Date.now() - startTime)},`;
const nextStepMsg = 'Run "delete_all_things_for_subscriptions.js" next to delete all [things] for the canceled subscriptions (results from this run will be loaded automatically unless overwritten).';

if (canceledSubscriptionIds.length < finalToCancelSet.size) {
    log.warn(`${timeMsg} only canceled ${canceledSubscriptionIds.length} out of ${finalToCancelSet.size} total subscriptionIds attempted.`);
    log.info(nextStepMsg);
    process.exit(1);
} else if (canceledSubscriptionIds.length === finalToCancelSet.size) {
    if (canceledSubscriptionIds.length === 0) {
        log.info(`Didn't cancel any subscriptions because none were found needing cancellation.`)
    } else {
        // Technically some of them may have already been canceled (and we still include those in the count), meh
        log.info(`${timeMsg} all ${finalToCancelSet.size} subscriptions canceled successfully.`);
        log.info(nextStepMsg);
    }
    process.exit(0);
} else {
    log.error(`lol wut ${canceledSubscriptionIds.length} ${finalToCancelSet.size}.`);
    process.exit(1);
}
