import type { Design, DesignActor, DesignPermissions } from "./design";

export function getDesignPermissions(design: Design, actor: DesignActor): DesignPermissions {
  const canManageProject = actor.manageProjectIds?.includes(design.projectId) ?? false;
  return {
    canDelete: design.origin !== "example"
      && design.origin !== "system"
      && (design.ownerActorId === actor.id || canManageProject)
  };
}

export function canDeleteDesign(design: Design, actor: DesignActor) {
  return getDesignPermissions(design, actor).canDelete;
}
