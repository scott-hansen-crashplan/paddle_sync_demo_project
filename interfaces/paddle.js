import axios from "axios";
import prettyMs from "pretty-ms";
import {API_VALUES} from "../config.sample.js";
import {createLogger} from "./logger_factory.js";
import {isDryRun, loadFromDataFileAndParse, writeResultsToFile} from "../impls/common/helpers.js";

class PaddleApi {
    static log = createLogger("PaddleRestApi");
    static getSubsPageSize = 200;
    static paddle = axios.create({
        baseURL: API_VALUES.paddleSandbox.url,
        timeout: 20_000, // These can take a while for requests that return a lot
        headers: { Authorization: `Bearer ${API_VALUES.paddleSandbox.apiKey}` }
    });

    static async getAndSaveAllActiveSubscriptionsInPaddle(saveFilename, productCode, cutoffDate) {
        let startTime = Date.now();
        let subscriptionsOfInterest = [];
        let hasMore = true;
        let afterVal = null;
        let currentPage = 1;
        let estimatedTotal = -1;

        this.log.info("Fetching subscriptions from Paddle...");

        while (hasMore) {
            let result = await this.#getNotCanceledSubscriptions(productCode, afterVal, cutoffDate);
            if (!result) {
                return result;
            }
            hasMore = result.hasMore;
            afterVal = result.after;
            estimatedTotal = result.estimatedTotal;

            let subsList = result.subs;

            this.log.info(
                `Page ${currentPage} retrieved, ${subsList.length} new interesting subscriptions found. ${currentPage * this.getSubsPageSize} total subscriptions parsed so far, out of an estimated ${estimatedTotal} total, with ${subscriptionsOfInterest.length} subscriptions of interest found.`
            );

            if (currentPage++ === 1) {
                this.log.info(
                    `Estimated total subscriptions in Paddle: ${estimatedTotal}. Checking if prior run data exists and is still valid...`
                );
                let priorRunData = loadFromDataFileAndParse(saveFilename, estimatedTotal);
                if (priorRunData) {
                    this.log.info("Results from prior run should be up-to-date, using saved data.");
                    return priorRunData;
                } else {
                    if (this.log.isAtLeastLogLevel("DEBUG")) {
                        this.log.debug(
                            `Estimated total subscriptions in Paddle (${estimatedTotal}) does not match value from prior run, fetching new data. This will take a few minutes, go take a break.`
                        );
                    } else {
                        this.log.info(
                            `Proceeding to grab all ${estimatedTotal} subscriptions in Paddle (at least until we reach the cutoff time). This will take a few minutes, go take a break.`
                        );
                    }
                }
            }
            subscriptionsOfInterest.push(...subsList);
        }

        this.log.info(
            `Completed fetching subscriptions from Paddle, with ${subscriptionsOfInterest.length} found. Time elapsed was ${prettyMs(
                Date.now() - startTime
            )}.`
        );

        if (writeResultsToFile(saveFilename, subscriptionsOfInterest, estimatedTotal)) {
            this.log.info(`Paddle subscription data saved to ${saveFilename}.`);
        } else {
            this.log.warn("Unable to save data. Continuing anyway.");
        }
        return subscriptionsOfInterest;
    }

    static async #getNotCanceledSubscriptions(productCode, afterVal, cutoffDate) {
        let resultObject = null;
        let estimatedTotal;

        await this.paddle.get("/subscriptions", {
                params: {
                    status: "active,paused,trialing,past_due",
                    order_by: "id[ASC]",
                    per_page: this.getSubsPageSize,
                    after: afterVal
                }
            })
            .then((response) => {
                estimatedTotal = response.data.meta.pagination.estimated_total;
                let dateEligibleSubs;

                if (cutoffDate) {
                    dateEligibleSubs = response.data.data.filter(sub => new Date(sub.created_at).getTime() < cutoffDate.getTime());
                } else {
                    dateEligibleSubs = response.data.data;
                }

                let hasMore;
                if (dateEligibleSubs.length === 0) {
                    // Since they're sorted ASC by id (which appears to be analogous to created_at time), we've reached a point after the cutoff date
                    this.log.info(`Subscriptions requests progress has passed the cutoff time of ${cutoffDate}, done requesting from Paddle.`);
                    hasMore = false;
                } else {
                    hasMore = response.data.meta.pagination.has_more;
                }

                let subListWithGivenProductId = dateEligibleSubs.filter(sub => {
                    const productIds = sub.items.map(item => {
                        return item.product.id;
                    });
                    return productIds.includes(productCode);
                });

                afterVal = new URL(response.data.meta.pagination.next).searchParams.get('after');

                resultObject = { subs:  subListWithGivenProductId, after: afterVal, hasMore: hasMore, estimatedTotal: estimatedTotal };
            })
            .catch((error) => {
                this.log.error(`Error fetching subscriptions: ${error.message}`);
            });

        return resultObject;
    }

    static aggregateSubscriptionIdsByCustomerId(subscriptionObjects) {
        let issuesEncountered = false;
        const aggregated = subscriptionObjects.reduce((acc, sub) => {
            let exists = false;
            if (!acc[sub.customer_id]) {
                this.log.trace(`Initializing new Set for customerId ${sub.customer_id}`);
                acc[sub.customer_id] = new Set();
            } else {
                exists = true;
                this.log.trace(`Subscription set already exists for customerId ${sub.customer_id}, proceeding to add.`);
            }
            let initialCount = acc[sub.customer_id].size;
            acc[sub.customer_id].add(sub.id);
            if (acc[sub.customer_id].size === initialCount) {
                this.log.debug(`Duplicate subscriptionId found for customerId ${sub.customer_id}: ${sub.id}.`);
                if (exists) {
                    this.log.error('Something really weird happened, put a break point here and take a look.');
                    issuesEncountered = true;
                }
            } else {
                this.log.trace(`Added subscriptionId ${sub.id} to customerId ${sub.customer_id}.`);
            }
            return acc;
        }, {});
        return issuesEncountered ? null : aggregated;
    }

    static async cancelSubscription(subscriptionId) {
        let result = false;
        if (isDryRun()) {
            this.log.debug(`Dry run enabled, skipping canceling subscriptionId '${subscriptionId}' and pretending it was done successfully.`);
            return true
        }
        this.log.info(`Canceling subscriptionId '${subscriptionId}'...`);
        await this.paddle.post(`/subscriptions/${subscriptionId}/cancel`, { effective_from: "immediately" })
            .then(_ => {
                this.log.info(`SubscriptionId '${subscriptionId}' canceled successfully.`);
                result = true;
            })
            .catch(error => {
                if (error.response?.data?.error?.code === 'subscription_update_when_canceled') {
                    this.log.info(`SubscriptionId '${subscriptionId}' is already canceled, this is fine.`);
                    result = true;
                } else {
                    this.log.error(`Error canceling subscriptionId '${subscriptionId}': ${error.message}.`);
                }
            });

        return result;
    }
}

export default PaddleApi;