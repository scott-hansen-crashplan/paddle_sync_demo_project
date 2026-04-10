export const RUN_PARAMETERS = {
    dryRun: true,
    logLevel: 'INFO',
    oneRoundMax: true,
}

const persistenceDir = 'data_persistence/';
export const PERSISTENCE_FILE_NAMES = {
    allPaddleSubscriptions: persistenceDir + 'paddle_subscriptions.txt',
    persistenceFile1: persistenceDir + 'persistence_file_1.txt',
    persistenceFile2: persistenceDir + 'persistence_file_2.txt',
    persistenceFile3: persistenceDir + 'persistence_file_3.txt',
    resultsFile1: persistenceDir + 'results_1.txt',
    idTranslationMap: persistenceDir + 'id_translation_map.txt',
    resultsFile2: persistenceDir + 'results_2.txt',
    resultsFile3: 'persistenceDir + results_3.txt',
    resultsFile4: persistenceDir + (RUN_PARAMETERS.dryRun ? 'dry_run_results_4.txt' : 'results_4.txt'),
    otherFile1: persistenceDir + 'other_file_1.txt',
    otherFile2: persistenceDir + (RUN_PARAMETERS.dryRun ? 'dry_run_faux_other_file_2.txt' : 'other_file_2.txt'),
    otherFile3: persistenceDir + (RUN_PARAMETERS.dryRun ? 'dry_run_fully_other_file_3.txt' : 'other_file_3.txt'),
}

const inputFilesDir = 'input_data';
export const INPUT_FILE_NAMES = {
    paddleSubscriptionsToCancel: inputFilesDir + '/subscriptions_to_cancel.txt',
}

export const NAMELESS_SERVICE_CSV_DUMPS = {
    dump: 'dump.csv',
}

export const API_VALUES = {
    paddleSandbox: {
        url: 'https://sandbox-api.paddle.com',
        apiKey: 'pdl_sdbx_apikey_1234',
    },
    namelessServerStaging: {
        url: 'https://something/api',
        username: 'foo',
        password: 'bar',
    }
}

export const SYNC_PARAMETERS = {
    cutoffDateIso8601: new Date("20XX-XX-XXT13:30:00Z"),
    productId: "pro_1234",
    skipPaddleSubscriptionCancellation: true,
}
