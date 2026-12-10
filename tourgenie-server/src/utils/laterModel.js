// A stand-in for a model whose feature hasn't landed on this branch yet.
//
// The admin console counts, lists, exports and cleans up records from every
// feature: bookings, notifications, trip sharing and so on. Some of those are
// built in later weeks. Until a feature's model is registered with mongoose,
// laterModel("Booking") behaves like an empty collection: counts are 0, lists
// are empty, deletes remove nothing. Once the real model is registered (its
// controller imports it at startup), every call goes to it instead, with no
// change here.
//
// When the feature lands, replace `laterModel("X")` with the real import.
import mongoose from "mongoose";

// A query that resolves to `value` whatever is chained onto it:
// Model.find().select().sort().limit().lean() → [].
function emptyQuery(value) {
  const query = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") return (resolve, reject) => Promise.resolve(value).then(resolve, reject);
        if (prop === "exec") return () => Promise.resolve(value);
        if (prop === "cursor") {
          return () => ({
            [Symbol.asyncIterator]: async function* nothingToRead() {},
            close: async () => {},
          });
        }
        return () => query;
      },
    }
  );
  return query;
}

function unavailable(name) {
  return () => {
    throw new Error(`${name} is not available yet`);
  };
}

function emptyModel(name) {
  return {
    modelName: name,
    schema: undefined,
    find: () => emptyQuery([]),
    findOne: () => emptyQuery(null),
    findById: () => emptyQuery(null),
    countDocuments: () => emptyQuery(0),
    estimatedDocumentCount: () => emptyQuery(0),
    distinct: () => emptyQuery([]),
    aggregate: () => emptyQuery([]),
    exists: () => emptyQuery(null),
    deleteOne: () => emptyQuery({ deletedCount: 0 }),
    deleteMany: () => emptyQuery({ deletedCount: 0 }),
    updateOne: () => emptyQuery({ matchedCount: 0, modifiedCount: 0 }),
    updateMany: () => emptyQuery({ matchedCount: 0, modifiedCount: 0 }),
    findByIdAndUpdate: () => emptyQuery(null),
    findOneAndUpdate: () => emptyQuery(null),
    create: unavailable(name),
    insertMany: unavailable(name),
  };
}

/** True once the named model has been registered by its own module. */
export function modelAvailable(name) {
  return Boolean(mongoose.models[name]);
}

/** The named model if it exists, otherwise an empty stand-in. */
export function laterModel(name) {
  const fallback = emptyModel(name);
  return new Proxy(
    {},
    {
      get(_target, prop) {
        // Looked up on every access, so a model registered after this module
        // loaded is still found.
        const source = mongoose.models[name] || fallback;
        const value = source[prop];
        return typeof value === "function" ? value.bind(source) : value;
      },
    }
  );
}

export default laterModel;
