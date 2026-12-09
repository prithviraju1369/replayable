export interface FigmaConfig {
  fileKey: string;
  token: string;
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  figmaFileKey: string | null;
  figmaToken: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  figmaFileKey?: string;
  figmaToken?: string;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  figmaFileKey?: string;
  figmaToken?: string;
}
