export interface Task {
  id: string
  title: string
  completed: boolean
  createdAt: string
}

export interface TodoList {
  id: string
  name: string
  tasks: Task[]
}

export interface Settings {
  name: string
  clockFormat: '12' | '24'
  showSeconds: boolean
  showGreeting: boolean
  showQuote: boolean
  showTodos: boolean
  customizeIconOnly: boolean
  locationIconOnly: boolean
  todoIconOnly: boolean
  frogpondIconOnly: boolean
  todoPosition: 'left' | 'right'
  clockPosition: 'center' | 'upper'
  overlay: number
}

export interface Workspace {
  version: 1
  lists: TodoList[]
  activeListId: string
  settings: Settings
  photoOffset: number
  photoDate: string
}
