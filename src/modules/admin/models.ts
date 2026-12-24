import { repository } from "../../core/repository";
export const reports = repository("report"),
  audits = repository("audit"),
  categories = repository("category"),
  content = repository("content"),
  settings = repository("setting");
