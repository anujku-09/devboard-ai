import { useTasksContext } from "../contexts/TaskContext";

export function useTasks() {
  return useTasksContext();
}
