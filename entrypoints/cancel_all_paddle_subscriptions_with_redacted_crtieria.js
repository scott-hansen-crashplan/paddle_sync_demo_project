// For [Jira ticket #]

import {createLogger} from "../interfaces/logger_factory.js";
import NamelessServer from "../interfaces/nameless_server.js";
import Paddle from "../interfaces/paddle.js";
import {
    appendResultsToFile,
    doesFileExist, thingDeletionLoop,
    isDryRun,
    loadFromDataFileAndParse,
    writeResultsToFile
} from "../impls/common/helpers.js";
import {PERSISTENCE_FILE_NAMES} from "../config.sample.js";
import prettyMs from "pretty-ms";

const startTime = new Date();

const log = createLogger('CancelAllSubsWithX');

log.info('Beginning task of finding and canceling subscriptions pertaining to [product-specific criteria]...');

log.debug('Getting list of [items] from [nameless service] database...');
const allItemsWithX = await NamelessServer.getAllPaddleThings();
if (!allItemsWithX) {
    log.error('Could not get list of [items] from [nameless service].  See logs above.');
    process.exit(1);
}
log.debug(`Got list of ${allItemsWithX.length} stuck Paddle [things] from [nameless service].`);

// Use a Map rather than a plain ol' JS object for better iterability, order preservation guarantee, and also just because
// it's closer to a proper language like Java (/snark).  Key will be the [something], value will be the [something else].
const finalSubscriptionsToCancelMap = new Map();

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

    // Important note: the query we use to get the [things] orders by `created` time, DESC.  That is needed because it will
    // guarantee that the oldest [things] for a given subscriptionId will be used as the value in cases where a single
    // subscriptionId has multiple [other things] associated with it (since the newer ones will be  overwritten by it).
    for (const itemWithX of allItemsWithX) {
        if (!alreadyCanceledSubscriptionIds.includes(itemWithX.subscription_id)) {
            finalSubscriptionsToCancelMap.set(itemWithX.subscription_id, itemWithX); // Yes it'll have a bonus subscriptionId, oh well
        } else {
            log.debug(`Subscription ${itemWithX.subscription_id} already canceled, skipping.`);
        }
    }
} else {
    for (const itemWithX of allItemsWithX) {
        finalSubscriptionsToCancelMap.set(itemWithX.subscription_id, itemWithX);
    }
}
if (finalSubscriptionsToCancelMap.size === 0) {
    log.info('No [things] found, there\'s either nothing to do or the query is wrong.');
    process.exit(0);
}
log.info(`Found ${finalSubscriptionsToCancelMap.size} unique subscriptionIds that [match criteria] and have not previously been canceled.`);

log.info('Beginning cancellation of those subscriptions...');
const canceledSubscriptionIds = [];
const thingObjectsToDelete = [];
let progress = 0;
for (const [subId, thing] of finalSubscriptionsToCancelMap) {
    if (await Paddle.cancelSubscription(subId)) {
        canceledSubscriptionIds.push(subId);
        thingObjectsToDelete.push(thing);
    }
    if ((++progress % 10) === 0) {
        log.info(`Periodic update:  ${progress} out of ${finalSubscriptionsToCancelMap.size} total subscription cancellation requests completed.`);
    }
}

let writeResult;
if (isDryRun()) {
    // Include extra data for dry run to help QA assess impact
    const bonusDataFields = ['subscription_id', 'bonus_field', 'bonus_field', 'bonus_field', 'bonus_field'];
    const dryRunBonusInfoToWrite = thingObjectsToDelete.map(e => bonusDataFields.map(f => e[f]).join(','));
    dryRunBonusInfoToWrite.unshift(bonusDataFields.join(','));
    writeResult = writeResultsToFile(alreadyDoneFile, dryRunBonusInfoToWrite);
} else {
    writeResult = appendResultsToFile(alreadyDoneFile, canceledSubscriptionIds);
}
if (!writeResult) {
    log.warn(`Could not write list of canceled subscriptions to ${alreadyDoneFile}.  Here they are for reference:\n\t${canceledSubscriptionIds.join("\n\t")}`);
}

if (canceledSubscriptionIds.length !== finalSubscriptionsToCancelMap.size) {
    log.warn(`Only ${canceledSubscriptionIds.length} of ${finalSubscriptionsToCancelMap.size} subscriptions were successfully canceled.`);
} else {
    log.info(`All ${finalSubscriptionsToCancelMap.size} subscriptions canceled successfully.`);
}

log.info(`Subscription cancellation complete, will now proceed to delete all [things] associated with those subscriptions from [nameless service] database...`);

const subListFile = PERSISTENCE_FILE_NAMES.otherFile2;
log.info(`Beginning task of deleting all [things meeting criteria] in '${subListFile}'...`);

let subList = loadFromDataFileAndParse(subListFile);

// Make sure list is of just subId strings, not objects (which is what is output by dry run mode)
if (subList.length > 0 && typeof subList[0] !== "string") {
    subList = subList.map((sub) => sub.subscription_id);
}

if (!subList) {
    log.error(`Could not load list of canceled subscriptions from '${subListFile}'.  See logs above.`);
    process.exit(1);
}
log.info(`Loaded ${subList.length} canceled subscriptions from '${subListFile}'.`);

if (isDryRun()) {
    log.info(`Dry run mode enabled, will not actually delete any [things].`);
} else {
    log.info(`Running in DANGER mode, will delete all [things meeting criteria] listed in ${subListFile}.  Abort now if you didn't mean to do this.`);
}

const alreadyCleanedFile = PERSISTENCE_FILE_NAMES.otherFile3;
log.debug(`Checking for previously cleaned up subscriptions in '${alreadyCleanedFile}'...`);
const alreadyCleanedList = loadFromDataFileAndParse(alreadyCleanedFile);
if (alreadyCleanedList && (alreadyCleanedList.length > 0)) {
    const filterSet = new Set(alreadyCleanedList);
    const initialSize = subList.length;
    log.info(`Filtering out subscriptions that were already cleaned up from the list of ${alreadyCleanedList.size} subscriptions to delete [things] for...`)
    subList = subList.filter(subId => !filterSet.has(subId));
    log.info(`Filtered out ${initialSize - subList.length} subscriptions, ${subList.length} subscriptions remain to clean up.`);
} else {
    log.info(`No list of previously-deleted subscriptions were found.  If this is the first time running or you intentionally deleted it, this is normal.  If not, consider aborting and investigating.`);
}

// On dry run, overwrite any existing deleted [things] list file on the first iteration, then build on it for the
// remainder of the current execution (it's set to false at the end of the loop).  Note that dry run and actual runs use
// different names for the results file, so there's no impact on the results file from one mode on the other.
let doOverwriteResultsFile = isDryRun();
let totalThingsDeleted = 0;
let totalSubscriptionsCleaned = 0;
let thingDeletionProgress = 0;
const progressUpdateInterval = 5;
const roundDurations = [];

log.info(`Entering main execution loop with ${subList.length} subscriptions to delete [things] for.  This may take a while, progress will be logged every ${progressUpdateInterval} subscriptions processed...`);

for (const subId of subList) {
    const roundStartTimestamp = new Date();
    thingDeletionProgress++;
    const subThings = await NamelessServer.getAllThingsForThingParentId(subId)

    if (thingDeletionProgress % progressUpdateInterval === 0) {
        const averageRoundDuration = roundDurations.reduce((a, b) => a + b) / roundDurations.length;
        log.info(`Progress update: ${thingDeletionProgress}/${subList.length} subscriptions processed, ${totalThingsDeleted} total [things] deleted so far.  Total elapsed time: ${prettyMs(Date.now() - startTime)}, estimated time remaining: ${prettyMs((subList.length - thingDeletionProgress) * averageRoundDuration)}.`);
    }

    if (!subThings) {
        log.warn(`Could not get [things] for subscriptionId=${subId}.  Continuing to next one.`);
        roundDurations.push(new Date() - roundStartTimestamp);
        continue;
    }
    if (subThings.length === 0) {
        log.info(`No [things] found for subscriptionId=${subId}.  Continuing to next one.`);
        roundDurations.push(new Date() - roundStartTimestamp);
        continue;
    }
    log.debug(`Found ${subThings.length} [things] for subscriptionId=${subId}.`);

    // Round == subscriptionId here
    const numThingsDeleted = await thingDeletionLoop(subThings, subId, doOverwriteResultsFile);
    totalThingsDeleted += numThingsDeleted;
    doOverwriteResultsFile = false;
    if (numThingsDeleted !== subThings.length) {
        log.warn(`Only deleted ${numThingsDeleted} of ${subThings.length} [things] for subscriptionId=${subId}, so something went wrong.  See logs for details.`);
    } else {
        log.debug(`Successfully deleted all ${subThings.length} [things] for subscriptionId=${subId}.`);
        appendResultsToFile(alreadyCleanedFile, [subId]);
        totalSubscriptionsCleaned++;
    }
    roundDurations.push(new Date() - roundStartTimestamp);
}

log.info(`Process completed after ${prettyMs(Date.now() - startTime)}, deleted ${totalThingsDeleted} [things] resulting in ${totalSubscriptionsCleaned} subscriptions being fully cleaned up (ie all related [things] deleted from [other thing]).`);
