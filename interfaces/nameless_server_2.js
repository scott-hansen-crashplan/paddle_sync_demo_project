import {getSomethingFromCsv} from "../impls/other_nameless_service/from_csv_dump.js";
import {NAMELESS_SERVICE_CSV_DUMPS} from "../config.sample.js";

export function loadOtherServiceIds() {
    return getSomethingFromCsv(NAMELESS_SERVICE_CSV_DUMPS.dump);
}