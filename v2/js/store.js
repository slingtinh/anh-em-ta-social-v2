export const store = {
  session: null,
  user: null,
  profile: null,
  profiles: [],
  departments: [],
  posts: [],
  notifications: [],
  view: "feed",
  loading: false
};

export function setStore(patch) {
  Object.assign(store, patch);
}
