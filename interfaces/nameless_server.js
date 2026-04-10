import NamelessServiceDatabase from "../impls/nameless_service/database/NamelessServiceDatabase.js";
import {createLogger} from "./logger_factory.js";
import {isDryRun, loadFromDataFileAndParse, writeResultsToFile} from "../impls/common/helpers.js";
import axios from "axios";
import {API_VALUES} from "../config.sample.js";
import fs from "fs";

class NamelessServer {
    static log = createLogger('NamelessServer');

    static namelessServer = axios.create({
        baseURL: API_VALUES.namelessServerStaging.url,
        timeout: 5_000,
        headers: { 'Authorization': `Basic ${btoa(API_VALUES.namelessServerStaging.username + ':' + API_VALUES.namelessServerStaging.password)}` }
    });

    static async deleteThing(thing) {
        let result = false;
        if (isDryRun()) {
            this.log.debug(`Not actually deleting thing with uid=${thing} since this is a dry run.`);
            return true;
        }

        await this.namelessServer.delete(`/thing/${thing}`)
            .then(_ => {
                result = true;
            })
            .catch(error => {
                this.log.warn(`Error deleting thing with uid=${thing}: ${error.message}.`);
            });

        return result;
    }

    static async retryThing(thingUid) {
        let result = false;
        if (isDryRun()) {
            this.log.debug(`Not actually retrying thing with uid=${thingUid} since this is a dry run.`);
            return true;
        }

        await this.namelessServer.post(`/thing/retry/${thingUid}`)
            .then(_ => {
                result = true;
            })
            .catch(error => {
                this.log.warn(`Error retrying thing with uid=${thingUid}: ${error.message}.`);
            });

        return result;
    }

    static async getThingsStuckOnSomeUpdate() {
        return this.getFromQuery('nameless_query3.sql');
    }

    static async getAllPaddleThings() {
        return this.getFromQuery('nameless_query2.sql');
    }

    static async getAllThingsForThingParentId(thingParentId) {
        return this.#getFromDynamicQuery(`nameless_query.sql`, 'SUB_ID', thingParentId);
    }

    static async #getFromDynamicQuery(query, substitutionKey, substitutionValue) {
        return NamelessServiceDatabase.dynamicQueryFromFile(query, substitutionKey, substitutionValue);
    }

    // TODO This should be private
    static async getFromQuery(query) {
        // TODO Make NamelessServer instance that is private member of this class...and I guess make these not all static methods
        return NamelessServiceDatabase.queryFromFile(query);
    }

    static async getSomeInfoForIdentifier(identifier) {
        let result;
        this.log.trace(`Getting some info for identifier=${identifier}`);
        await this.namelessServer.get(`/some_info/${identifier}`)
            .then(response => {
                result = response;
            })
            .catch(error => {
                // Caller can deal with the error
                result = error;
            });

        return result;
    }

    static async translateIdsFromFile(firstIds, filename) {
        if (filename) {
            this.log.debug(`Checking to see if existing translated Id data exists at ${filename}...`);
            const existingData = loadFromDataFileAndParse(filename, firstIds.size);
            if (existingData) {
                return new Set(existingData.map(foo => foo.bar));
            }
        }

        const otherIds = [];
        let unexpectedErrorCount = 0;

        for (let firstId of firstIds) {
            const result = await this.getSomeInfoForIdentifier(firstId);

            if (!result) {
                this.log.debug(`Getting otherId for firstId=${firstId} not successful, skipping.`);
                continue;
            }

            if (result.status !== 200) {
                if (result.status === 403) {
                    this.log.debug(`Customer with firstId=${firstId} not found, skipping.`);
                    continue;
                }
                this.log.error(`Unexpected error getting subscriptionId for firstId=${firstId}: ${result.status}`);
                unexpectedErrorCount++;
                continue;
            }

            otherIds.push({ firstId: firstId, customerId: result.data.paddleId }); // `billingId` is Paddle's customerId key
        }

        if (unexpectedErrorCount > 0) {
            this.log.warn(`Encountered ${unexpectedErrorCount} unexpected errors while getting firstIds for otherIds. Address and try again.`);
            return null;
        }

        if (filename) {
            if (!writeResultsToFile(filename, otherIds, firstIds.length)) {
                this.log.warn('Unable to save data.  Continuing anyway.');
            } else {
                this.log.info(`CustomerIds saved to ${filename}.`);
            }
        }

        // Ensure no duplicates by returning as a set
        return new Set(otherIds.map(cust => cust.customerId));
    }
}

export default NamelessServer;