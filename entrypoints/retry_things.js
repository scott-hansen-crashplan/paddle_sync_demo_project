// Originally created for [Jira ticket #], which pertains to [scenario code].  Add additional tickets to their respective mode below as needed.

import {createLogger} from "../interfaces/logger_factory.js";
import NamelessServer from "../interfaces/nameless_server.js";
import {thingRetryLoop} from "../impls/common/helpers.js";

const log = createLogger('RetryNamelessServiceThings');

const thingTypeQueryMap = {'SCENARIO_CODE': 'nameless_query4.sql'};
const thingTypes = Object.keys(thingTypeQueryMap);

if ((process.argv.length !== 3) || !thingTypes.includes(process.argv[2].toUpperCase())) {
    log.info(`Usage: \`node retry_things.js thingType\`.  Recognized values for thingType: ${thingTypes.join(',')}`);
    process.exit(1);
}

let thingType = process.argv[2].toUpperCase();
const queryToUse = thingTypeQueryMap[thingType];
if (!queryToUse) {
    log.error(`Unexpected error: Query for thingType '${thingType}' not found.`);
    process.exit(1);
}

log.info(`Beginning task of retrying things pertaining to given thingType of '${thingType}'.`)

log.debug(`Getting things using query ${queryToUse}...`)
const things = await NamelessServer.getFromQuery(queryToUse);
if (!things) {
    log.error(`Unexpected error: Could not get [things] from query ${queryToUse}.`);
}

log.info(`Found ${things.length} [things] matching given thingType of '${thingType}'.`);

const thingsToRetry = things.map(e => e.thing_uid);

log.info(`Beginning retry of ${things.length} [things]...`);
const thingsRetried = await thingRetryLoop(thingsToRetry);

if (thingsRetried === things.length) {
    log.info(`Successfully retried all ${things.length} [things].`);
    process.exit(0);
} else {
    log.warn(`Only retried ${thingsRetried} of ${thingsToRetry.length} [things].  See logs for details.`);
    process.exit(1);
}