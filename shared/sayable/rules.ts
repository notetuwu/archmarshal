// Every rule, in the order they are tried: the first that matches at a place says it.
import type { Rule } from "./context";
import { DATE_RULES } from "./rules-dates";
import { MONEY_RULES } from "./rules-money";
import { NUMBER_RULES } from "./rules-numbers";
import { TEXT_RULES } from "./rules-text";

export const RULES: Rule[] = [...TEXT_RULES, ...DATE_RULES, ...MONEY_RULES, ...NUMBER_RULES];
