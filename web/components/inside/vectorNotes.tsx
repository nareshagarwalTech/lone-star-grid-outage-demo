// Learning mode only: how to explain each step of the "Embeddings" layer aloud, and the questions that usually follow.
// Numbers that a rebuild can move are not written here. They are on the step itself.
import type { WalkStep } from "./Walk";

export const VECTOR_NOTES: Record<string, Pick<WalkStep, "say" | "asked">> = {
  miss: {
    say: "“Our search turns text into numbers by counting words. Ask how two requests are kept from writing at once, and the best answer says ‘requests take turns’. It shares almost no words with the question, so word search misses it. A neural model puts it first. But look at the second row: the same model does worse on the other answer. So I measured before choosing.”",
    asked: [
      { q: "What is the difference between keyword, word-count vector and neural search?", a: "Keyword search (BM25) scores exact words, and rare words count for more. A word-count vector (TF-IDF, then SVD) also groups words that often appear together in these files. A neural vector comes from a model trained on a very large number of sentence pairs, so it knows that “take turns” and “same time” are related before it sees our files." },
      { q: "Would you replace keyword search with it?", a: "No. Exact names such as SOP-006 or a function name are better found by keyword. Use both and join the two rankings." },
      { q: "Is the neural search live?", a: "The chunk vectors were made ahead of time and saved. The comparison with all chunks runs now on the server. If you type your own question, its vector is made now, in the browser." },
    ],
  },
  make: {
    say: "“First the text is cut into tokens, which are words or pieces of words. Six layers of the model let each token look at the others, so ‘line’ next to ‘power’ gets different numbers from ‘line’ next to ‘file’. Then all tokens are averaged into one list of 384 numbers. That list is the embedding.”",
    asked: [
      { q: "What does one of the 384 numbers mean?", a: "Nothing on its own. The model was trained only so that texts with the same meaning end up close. In the word-count vector you can still list the words behind a position. Here you can’t." },
      { q: "How was the model trained?", a: "With pairs of texts that belong together, such as a question and its answer. Training pulls each pair closer and pushes the other texts in the same batch away. This is called contrastive learning." },
      { q: "Is this the model that writes the answers?", a: "No. This one only turns text into numbers and can’t write. Claude writes the answer later, from the chunks that search found." },
      { q: "Why run it in the browser?", a: "The server has 512 MB and is nearly full. The small model fits in a browser, and the typed question goes to our server only as text and 384 numbers. In production the model would be a service of its own." },
    ],
  },
  compare: {
    say: "“Two vectors are compared position by position. Multiply, add up, done. A small example with three numbers: the question is 0.6, 0.8, 0 and the chunk is 0.8, 0.6, 0. That gives 0.48 plus 0.48 plus 0, so 0.96, which is very close. The real one does the same with 384 numbers.”",
    asked: [
      { q: "Cosine, dot product or distance?", a: "Every vector here has length 1. Then the dot product is the cosine, and ordering by straight-line distance gives the same order. Databricks uses straight-line distance (L2), so vectors must be scaled to length 1 first if you want cosine." },
      { q: "Can I compare a word-count vector with a neural one?", a: "No. Position 5 means something else in each. The question and the chunks must go through the same model and the same version." },
      { q: "What is a good closeness score?", a: "There is no fixed value. It depends on the model and the texts. Use it to order results, and test a cut-off on your own questions before you rely on it." },
    ],
  },
  proof: {
    say: "“I did not assume that neural is better. I ran 43 labelled questions through both. Vector against vector, neural clearly finds more. But we also search exact words and rank the best 30 again, and those two already repair most misses. In the full search the gain is one fact, which could be chance. So I would not pay for the model yet.”",
    asked: [
      { q: "Is one more fact a real improvement?", a: "Not proven. With this few questions, a difference of one can be luck. I would collect more questions, best from real users, before deciding." },
      { q: "Why is ‘joined with exact words’ slightly worse with neural?", a: "Joining uses only the places in the two lists. A chunk that is average in both can pass one that is excellent in one. The difference is three facts, so I would not read much into it." },
      { q: "How would you improve it?", a: "Tune the second look for neural vectors, cut chunks at one topic, and try a larger model. Change one thing at a time and keep the 16 held-back questions for the final check." },
      { q: "What is recall?", a: "Facts found divided by facts needed. For example, 71 found of 112 needed is 63%." },
    ],
  },
  limits: {
    say: "“This explains the odd result from the first step. The chunk holds four rules, and its vector is the average of all four. It is like mixing four paints: you get grey. Give the lock rule its own vector and it climbs hundreds of places. The other lesson is that closeness is not truth: ‘Silver to Gold’ and ‘Gold to Silver’ look almost identical to the model.”",
    asked: [
      { q: "So should chunks be as small as possible?", a: "No. A tiny chunk loses the text around it that Claude needs. A common answer is to search small pieces and then send the larger section they came from." },
      { q: "How do you handle long documents?", a: "Cut below the model’s limit, or use a model that reads more. Also check for silent cutting: the model gives no error when it drops the end." },
      { q: "How do you stop the opposite answer from being used?", a: "Closeness only nominates. Then something else decides: here a check on numbers, dates, negation and word order for the cache, and Claude reading the actual text for an answer." },
    ],
  },
  store: {
    say: "“A vector database is less exotic than it sounds. This is a normal table with one column that holds 384 numbers, and a search is ORDER BY closeness LIMIT 6. What a real vector database adds is a fast index, filters that work together with it, updates while people search, and permissions.”",
    asked: [
      { q: "Why does it matter when the filter runs?", a: "Choose Written guides and switch the filter to After the search. The six closest are picked first and then thrown away, so the user gets fewer results or none. For permissions, the filter must run during the search." },
      { q: "Which vector database would you choose?", a: "Start with what the team already runs. In Postgres, that is pgvector. On Databricks, it is Vector Search (now named AI Search), because it follows the Delta table and uses the same permissions. A separate product needs a reason, such as a very large collection or many searches per second." },
      { q: "Is SQLite a vector database?", a: "Not by itself. Here it stores the vectors as bytes, and a small function of ours measures closeness for every row. That is enough for a few thousand chunks. The sqlite-vec extension adds a proper vector column." },
      { q: "What happens when a document changes?", a: "Its chunks are cut again, only the changed ones get new vectors, and old rows are deleted by chunk id. If you skip the delete, search returns text that no longer exists." },
    ],
  },
  index: {
    say: "“Think of finding a house in an unknown country. First you take a motorway to the right region, then a main road, then small streets. The graph is built like that: the top level has very few chunks and long jumps, and the ground level has all of them. The name is HNSW. You trade a little accuracy for a lot less work, and the number of candidates is the dial.”",
    asked: [
      { q: "What does HNSW stand for?", a: "Hierarchical Navigable Small World. Hierarchical is the levels. Small world means that a few links lead from any chunk to any other." },
      { q: "What are the main settings?", a: "Links per chunk (M, 8 here, 16 on the ground level), how widely it looks while building (ef_construction, 200 here), and how many candidates it keeps while searching (ef_search, the menu above). The first two are fixed when the index is built. The last can change for every search." },
      { q: "Are there other methods?", a: "Yes. IVF sorts vectors into groups and searches only the nearest groups. It is quicker to build and smaller, but needs a training step. DiskANN keeps most of a graph on disk for very large collections." },
      { q: "Why does it miss some?", a: "The search stops when no waiting candidate is better than the ones it keeps. A close chunk that is linked only through worse ones is never reached. Keep more candidates and it is found." },
      { q: "Is this a real graph?", a: "Yes. The library hnswlib built it from these chunks. Our server follows its links in Python, so each step can be shown." },
    ],
  },
  scale: {
    say: "“At our size, exact search takes a tenth of a millisecond, so an index would solve a problem we don’t have. At a million vectors, exact takes over a hundred milliseconds on one core and the graph still takes a fraction of one. That is where it pays. The price is memory, build time and a few missed results.”",
    asked: [
      { q: "At what size would you switch?", a: "When exact search no longer fits the time you have. On one core, 100,000 vectors took about 14 ms here, which is still fine next to a model call of several seconds. With many users at once you switch earlier, because each search blocks a core." },
      { q: "How do you reduce memory?", a: "Store each number in 1 byte. The table shows almost nothing is lost. With 1 bit per number you lose a lot, unless you check the best candidates again with the full numbers. That is called rescoring." },
      { q: "Are the million vectors yours?", a: "No. They are arXiv paper titles that Qdrant publishes for speed tests, made with the same model. Our own files give fewer than 2,000 chunks. Times come from a 4-core cloud machine, not from this server." },
      { q: "What limits a managed service?", a: "Databricks lists about 320 million vectors of 768 numbers for a standard endpoint and about 1 billion for a storage-optimized one, which is slower (documentation read in December 2026). Check the current page before you size anything." },
    ],
  },
  here: {
    say: "“So the live app stays with word counts, on purpose. It is small, it is cheap, and the test shows that a neural model would add almost nothing today. The Databricks version is set up for growth: a neural model, an index that follows the table, and a search that joins both kinds. I know what would make me switch, and I can measure it.”",
    asked: [
      { q: "Did the Databricks version do better?", a: "It was not compared on these 43 questions, so I can’t claim that. Its notebook has its own test, which compares vector search with the joined search." },
      { q: "How would you change the model in production?", a: "Make a second index with the new model next to the old one, run the test questions on both, switch the readers over, then delete the old one. Never mix vectors of two models in one index." },
      { q: "What would you watch in production?", a: "Facts found on a fixed set of questions, how often the approximate search agrees with the exact one, search time for the slowest 5%, how far the index is behind the table, and cost." },
    ],
  },
};
