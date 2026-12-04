// Knowledge shared between departments (migration 0009): the shape of GET knowledge/departments.
// The server side is server/memory/knowledge.ts.

export interface DepartmentKnowledge {
  department: string;
  /** Live items shared with the department. */
  shared: number;
  /** Of those, past their review date. */
  dueForReview: number;
  /** Shared items no longer verified (disputed or revised since): agents no longer see them. */
  notVerified: number;
  /** Pairs of shared items for the same task with different content: worth a look. */
  possibleConflicts: number;
  /** Items that belong to the department (memory_items.department). */
  owned: number;
  lastSharedAt: string | null;
}

export interface DepartmentKnowledgeAnswer {
  departments: DepartmentKnowledge[];
}
